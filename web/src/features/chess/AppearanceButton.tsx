import { useMemo, useRef, useState } from 'react'
import { Chessboard, useChessGame } from 'gigaboard'
import { Button, Dialog, Field, Select, Switch } from '@/shared/ui'
import { boardProps, boards, defaults, sets, useAppearanceSettings, type Appearance } from './appearance'
import { readBoardImage } from './appearance-image'
import type { Words } from './words'
import './appearance.css'

const titles: Record<Appearance['board'], [string, string]> = {
  classight: ['鼠尾草', 'Classight sage'], blue: ['雾蓝', 'Blue'], brown: ['浅棕', 'Brown'],
  cafeCreme: ['牛奶咖啡', 'Café crème'], canvas: ['画布', 'Canvas'], chesscomBlue: ['经典蓝', 'Classic blue'],
  chesscomGreen: ['经典绿', 'Classic green'], darkWood: ['深色木纹', 'Dark wood'], deuteranopia: ['红绿色觉辅助', 'Deuteranopia'],
  espresso: ['浓缩咖啡', 'Espresso'], green: ['青草', 'Green'], highContrast: ['高对比度', 'High contrast'],
  ic: ['冰灰', 'Ice grey'], leather: ['皮革', 'Leather'], marble: ['大理石', 'Marble'], neon: ['霓虹', 'Neon'],
  newspaper: ['新闻纸', 'Newspaper'], olive: ['橄榄', 'Olive'], pink: ['樱粉', 'Pink'], purple: ['紫罗兰', 'Purple'],
  tritanopia: ['蓝黄色觉辅助', 'Tritanopia'], walnut: ['胡桃木', 'Walnut'], wood: ['原木', 'Wood'],
}

const cells = ['p', 'n', 'b', 'r', 'q', 'k']

export function AppearanceButton({ w }: { w: Words }) {
  const [open, setOpen] = useState(false)
  const title = w.language === 'en' ? 'Board appearance' : '棋盘外观'
  return <>
    <Button size="sm" icon="image" onClick={() => setOpen(true)}>{title}</Button>
    {open && <Editor title={title} w={w} close={() => setOpen(false)} />}
  </>
}

function Editor({ title, w, close }: { title: string; w: Words; close: () => void }) {
  const en = w.language === 'en'
  const tr = (zh: string, english: string) => en ? english : zh
  const { settings, save } = useAppearanceSettings()
  const [draft, setDraft] = useState(settings)
  const [selected, select] = useState(2)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const target = useRef<number | null>(null)
  const model = useChessGame()
  const preview = useMemo(() => boardProps(draft), [draft])
  const update = (changes: Partial<Appearance>) => setDraft(old => ({ ...old, ...changes }))
  const label = (cell: number) => (cell > 6 ? w.black : w.white) + (en ? ' ' : '') + w.pieces[cells[(cell - 1) % 6]!]

  function choose(cell: number | null) {
    target.current = cell
    picker.current?.click()
  }

  async function loadImage(file: File) {
    const cell = target.current
    setError('')
    setBusy(true)
    try {
      const src = await readBoardImage(file, cell ? 'piece' : 'board')
      if (cell) update({ overrides: { ...draft.overrides, [cell]: src } })
      else update({ background: src })
    } catch {
      setError(tr('无法读取图片，请选择 5 MB 以内的 PNG、JPEG 或 WebP 文件。', 'Choose a valid PNG, JPEG or WebP image up to 5 MB.'))
    } finally { setBusy(false) }
  }

  function apply() {
    try { save(draft); close() }
    catch { setError(tr('浏览器无法保存外观，请允许本地存储或减少自定义图片。', 'Allow browser storage or remove some custom images before saving.')) }
  }

  return <Dialog open size="lg" title={title} onClose={close} footer={<>
    <Button variant="ghost" className="chess-skin-reset" disabled={busy} onClick={() => { setDraft(defaults); setError('') }}>
      {tr('恢复默认', 'Restore defaults')}
    </Button>
    <Button onClick={close}>{w.close}</Button>
    <Button variant="primary" disabled={busy} onClick={apply}>{tr('保存外观', 'Save appearance')}</Button>
  </>}>
    <div className="chess-skin">
      <div className="chess-skin-preview">
        <div className="chess-skin-frame">
          <Chessboard game={model} {...preview} ariaLabel={tr('棋盘预览', 'Board preview')} ranksPosition="left" viewOnly sound={false} />
        </div>
        <Switch label={tr('显示坐标', 'Show coordinates')} checked={draft.coordinates} onChange={e => update({ coordinates: e.target.checked })} />
        <p>{tr('仅为当前账号保存在此浏览器，对局和回放共用。', 'Saved in this browser for your account, for both games and replays.')}</p>
      </div>
      <div className="chess-skin-controls">
        <Field label={tr('棋盘主题', 'Board theme')}>
          <Select value={draft.board} onChange={e => update({ board: e.target.value as Appearance['board'], light: undefined, dark: undefined })}>
            {Object.entries(titles).map(([key, names]) => <option key={key} value={key}>{names[en ? 1 : 0]}</option>)}
          </Select>
        </Field>
        <div className="chess-skin-colors">
          {(['light', 'dark'] as const).map(shade => <label key={shade}>
            <input type="color" value={draft[shade] ?? boards[draft.board]['--gb-sq-' + shade]}
              onChange={e => update({ [shade]: e.target.value })} />
            {shade === 'light' ? tr('浅色格', 'Light squares') : tr('深色格', 'Dark squares')}
          </label>)}
          {(draft.light || draft.dark) && <Button size="sm" variant="ghost" onClick={() => update({ light: undefined, dark: undefined })}>{tr('还原配色', 'Reset colors')}</Button>}
        </div>
        <input hidden type="file" accept="image/png,image/jpeg,image/webp" ref={picker} onChange={e => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void loadImage(file)
        }} />
        <div className="chess-skin-actions">
          <Button size="sm" icon="upload" disabled={busy} onClick={() => choose(null)}>
            {draft.background ? tr('更换底图', 'Replace background') : tr('添加棋盘底图', 'Add background')}
          </Button>
          {draft.background && <Button variant="ghost" size="sm" disabled={busy} onClick={() => update({ background: undefined })}>{tr('移除底图', 'Remove background')}</Button>}
        </div>
        {draft.background && <label className="chess-skin-opacity">{tr('底图强度', 'Background strength')}
          <input type="range" min={0} max={100} value={draft.opacity} onChange={e => update({ opacity: e.target.valueAsNumber })} />
          <span>{draft.opacity}%</span>
        </label>}
        <Field label={tr('棋子样式', 'Piece set')}>
          <Select value={draft.pieces} onChange={e => update({ pieces: e.target.value as Appearance['pieces'] })}>
            {Object.entries(sets).map(([key, name]) => <option key={key} value={key}>{name}{key === 'gigaDiagram' ? '' : tr('（在线）', ' (online)')}</option>)}
          </Select>
        </Field>
        <div className="chess-skin-pieces" role="group" aria-label={tr('选择要替换的棋子', 'Choose a piece to replace')}>
          {Array.from({ length: 12 }, (_, i) => i + 1).map(cell => <button type="button" key={cell} title={label(cell)} aria-label={label(cell)}
            aria-pressed={selected === cell} data-custom={!!draft.overrides[cell]} onClick={() => select(cell)}>
            {preview.pieces({ cell, square: 0 })}
          </button>)}
        </div>
        <div className="chess-skin-actions">
          <Button size="sm" icon="upload" disabled={busy} onClick={() => choose(selected)}>{tr('替换', 'Replace ') + label(selected)}</Button>
          {draft.overrides[selected] && <Button size="sm" variant="ghost" disabled={busy} onClick={() => {
            const overrides = { ...draft.overrides }
            delete overrides[selected]
            update({ overrides })
          }}>{tr('还原此棋子', 'Restore piece')}</Button>}
        </div>
        <p>{tr('支持 PNG、JPEG、WebP，每张最多 5 MB。', 'PNG, JPEG or WebP, up to 5 MB per image.')}</p>
      </div>
    </div>
    {error && <p role="alert" className="field__error">{error}</p>}
  </Dialog>
}
