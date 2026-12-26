/* Classight Android shell enhancements. Runs after each page load of https://hzqj2701.top.
 * 1) blob: downloads (courseware download, timetable JSON export) -> base64 -> native MediaStore Downloads/Classight
 * 2) PDF iframes (Android WebView has no built-in PDF viewer) -> floating native helper button
 *    - signed /api/v1/speech/preview/.../file URL: open in Chrome (the signed URL is anonymous)
 *    - blob: PDF (converted-on-the-fly courseware preview): save to Downloads and offer to open
 */
(function () {
  if (window.__classightNativeHooked) return;
  window.__classightNativeHooked = true;
  var bridge = window.ClassightNative || null;

  function toast(msg) {
    try { if (bridge && bridge.toast) bridge.toast(msg); } catch (e) {}
  }

  // ---- 1. blob: anchor downloads ----
  document.addEventListener('click', function (e) {
    var target = e.target;
    var a = target && target.closest ? target.closest('a[download]') : null;
    if (!a) return;
    var href = a.getAttribute('href') || '';
    if (href.indexOf('blob:') !== 0) return; // normal URLs go through the native DownloadListener
    e.preventDefault();
    e.stopPropagation();
    var name = a.getAttribute('download') || 'download';
    fetch(href).then(function (r) { return r.blob(); }).then(function (blob) {
      var reader = new FileReader();
      reader.onloadend = function () {
        var res = String(reader.result || '');
        var idx = res.indexOf(',');
        var data = idx >= 0 ? res.slice(idx + 1) : '';
        if (!data) { toast('下载失败：文件为空'); return; }
        if (bridge && bridge.saveBase64) bridge.saveBase64(name, blob.type || 'application/octet-stream', data, false);
        else toast('当前版本不支持该下载');
      };
      reader.onerror = function () { toast('下载失败：无法读取文件'); };
      reader.readAsDataURL(blob);
    }).catch(function () { toast('下载失败，请重试'); });
  }, true);

  // ---- 2. PDF iframe helper ----
  var BTN_ID = 'classight-pdf-helper';
  var current = null;

  function frameKind(f) {
    var src = f.getAttribute('src') || f.src || '';
    if (!src) return null;
    if (src.indexOf('/api/v1/speech/preview/') >= 0 && src.indexOf('/file') >= 0) return { kind: 'signed', src: src };
    if (src.indexOf('blob:') === 0 && f.classList && f.classList.contains('pv__frame')) return { kind: 'blob', src: src };
    return null;
  }

  function removeButton() {
    var old = document.getElementById(BTN_ID);
    if (old) old.remove();
    current = null;
  }

  function makeButton(info) {
    var btn = document.createElement('button');
    btn.id = BTN_ID;
    btn.type = 'button';
    btn.textContent = info.kind === 'signed' ? '在浏览器中打开 PDF' : '保存 PDF 到下载';
    btn.style.cssText = [
      'position:fixed', 'z-index:2147483000', 'right:16px', 'bottom:24px', 'border:0', 'cursor:pointer',
      'background:#2563eb', 'color:#fff', 'padding:11px 18px', 'border-radius:999px',
      'font:600 14px/1.2 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Noto Sans SC",sans-serif',
      'box-shadow:0 8px 24px rgba(15,23,42,.28)', 'letter-spacing:.2px'
    ].join(';');
    btn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (info.kind === 'signed') {
        try { bridge.openInBrowser(new URL(info.src, location.href).href); } catch (e) { toast('无法打开链接'); }
        return;
      }
      btn.disabled = true;
      btn.textContent = '正在保存…';
      fetch(info.src).then(function (r) { return r.blob(); }).then(function (blob) {
        var reader = new FileReader();
        reader.onloadend = function () {
          var res = String(reader.result || '');
          var idx = res.indexOf(',');
          var data = idx >= 0 ? res.slice(idx + 1) : '';
          var base = (document.title || 'classight').replace(/[\\/:*?"<>|]/g, '_').trim().slice(0, 50) || 'classight';
          if (bridge && bridge.saveBase64) bridge.saveBase64(base + '.pdf', 'application/pdf', data, true);
          btn.disabled = false;
          btn.textContent = info.kind === 'signed' ? '在浏览器中打开 PDF' : '保存 PDF 到下载';
        };
        reader.onerror = function () { btn.disabled = false; btn.textContent = '保存 PDF 到下载'; toast('保存失败'); };
        reader.readAsDataURL(blob);
      }).catch(function () {
        btn.disabled = false;
        btn.textContent = '保存 PDF 到下载';
        toast('保存失败，请重试');
      });
    });
    return btn;
  }

  function check() {
    try {
      var frames = document.querySelectorAll('iframe');
      var found = null;
      for (var i = 0; i < frames.length; i++) {
        var f = frames[i];
        if (!f.getClientRects || f.getClientRects().length === 0) continue;
        var info = frameKind(f);
        if (info) { found = info; break; }
      }
      if (!found) { if (current) removeButton(); return; }
      if (current && current.kind === found.kind && current.src === found.src) return;
      removeButton();
      current = found;
      document.body.appendChild(makeButton(found));
    } catch (e) { /* never break the page for the helper */ }
  }

  setInterval(check, 700);
  window.addEventListener('load', check);
  document.addEventListener('visibilitychange', check);
  check();
})();
