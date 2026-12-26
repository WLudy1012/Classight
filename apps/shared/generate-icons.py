from PIL import Image, ImageDraw
import os, math

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = 1024
def make_icon(size=S, round_mask=False):
    ss = 4
    W = size * ss
    img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # rounded square with subtle vertical gradient
    r = int(W * 0.225)
    grad = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grad)
    top = (20, 31, 54); bot = (8, 14, 28)
    for y in range(W):
        t = y / (W - 1)
        col = tuple(int(top[i] * (1 - t) + bot[i] * t) for i in range(3)) + (255,)
        gd.line([(0, y), (W, y)], fill=col)
    mask = Image.new("L", (W, W), 0)
    md = ImageDraw.Draw(mask)
    if round_mask:
        md.ellipse([0, 0, W - 1, W - 1], fill=255)
    else:
        md.rounded_rectangle([0, 0, W - 1, W - 1], radius=r, fill=255)
    img.paste(grad, (0, 0), mask)
    # corner brackets (like favicon, scaled)
    def pt(x, y): return (W * x, W * y)
    sw = int(W * 0.062)
    col = (248, 250, 252, 255)
    x1, x2, y1, y2 = 0.235, 0.765, 0.235, 0.765
    arm = 0.155
    for (cx, cy, dx, dy) in [(x1, y1, 1, 1), (x2, y1, -1, 1), (x1, y2, 1, -1), (x2, y2, -1, -1)]:
        d.line([pt(cx, cy), pt(cx + dx * arm, cy)], fill=col, width=sw)
        d.line([pt(cx, cy), pt(cx, cy + dy * arm)], fill=col, width=sw)
        # square caps
        for (px, py) in [(cx, cy), (cx + dx * arm, cy), (cx, cy + dy * arm)]:
            rr = sw // 2
            d.rectangle([pt(px, py)[0] - rr, pt(px, py)[1] - rr, pt(px, py)[0] + rr, pt(px, py)[1] + rr], fill=col)
    # orange dot with soft glow
    dot_r = W * 0.078
    for i in range(10, 0, -1):
        a = int(38 * (1 - i / 10) ** 2)
        rr = dot_r * (1 + i * 0.16)
        d.ellipse([W / 2 - rr, W / 2 - rr, W / 2 + rr, W / 2 + rr], fill=(255, 106, 61, a))
    d.ellipse([W / 2 - dot_r, W / 2 - dot_r, W / 2 + dot_r, W / 2 + dot_r], fill=(255, 106, 61, 255))
    return img.resize((size, size), Image.LANCZOS)

# Android launcher icons (legacy mipmaps)
res = os.path.join(BASE, "android", "app", "src", "main", "res")
for dpi, px in {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}.items():
    folder = os.path.join(res, "mipmap-" + dpi)
    os.makedirs(folder, exist_ok=True)
    make_icon(px).save(os.path.join(folder, "ic_launcher.png"))
    make_icon(px, round_mask=True).save(os.path.join(folder, "ic_launcher_round.png"))
# App icon for Electron
assets = os.path.join(BASE, "desktop", "assets")
os.makedirs(assets, exist_ok=True)
ico512 = make_icon(512)
ico512.save(os.path.join(assets, "icon.png"))
ico512.save(os.path.join(assets, "icon.ico"), format="ICO", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
# also a 256 png for electron window icon on Windows/Linux
make_icon(256).save(os.path.join(assets, "icon-256.png"))
print("icons generated")
for root, _, files in os.walk(res):
    for f in files:
        if f.endswith(".png"): print(os.path.join(root, f).replace(BASE + "\\", ""), os.path.getsize(os.path.join(root, f)))
