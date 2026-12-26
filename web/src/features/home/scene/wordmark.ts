const FONT_STACK = '"Geist Variable", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif'
const WEIGHT = 800

export async function ensureWordmarkFonts(text: string) {
  try {
    await Promise.all([
      document.fonts.load(`${WEIGHT} 200px "Geist Variable"`, text),
      document.fonts.load('600 200px "Noto Sans SC"', text),
    ])
  } catch {
    // The canvas falls back to system fonts.
  }
}

export function drawWordmark(text: string, color: string) {
  const canvas = document.createElement('canvas')
  const probe = canvas.getContext('2d')!
  const font = (size: number) => `${WEIGHT} ${size}px ${FONT_STACK}`
  probe.font = font(240)
  const size = Math.min(240, Math.floor(3600 * 240 / Math.max(1, probe.measureText(text).width)))
  probe.font = font(size)
  if ('letterSpacing' in probe) probe.letterSpacing = `${-size * 0.045}px`
  const { actualBoundingBoxLeft, actualBoundingBoxRight, actualBoundingBoxAscent, actualBoundingBoxDescent } = probe.measureText(text)
  const w = Math.max(1, actualBoundingBoxLeft + actualBoundingBoxRight)
  const h = Math.max(1, actualBoundingBoxAscent + actualBoundingBoxDescent)
  const containsHan = /\p{Script=Han}/u.test(text)
  const shear = containsHan ? 0.08 : 0.125
  const offset = h * 0.046
  const gap = h * (containsHan ? 0.015 : 0.026)
  const margin = Math.ceil(h * 0.025) + 1
  canvas.width = Math.ceil(w + h * shear + offset + margin * 2)
  canvas.height = Math.ceil(h + margin * 2)

  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.font = font(size)
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${-size * 0.045}px`
  ctx.fillStyle = color
  const baseline = actualBoundingBoxAscent + margin
  const inkLeft = margin + actualBoundingBoxLeft + shear * actualBoundingBoxDescent
  const plane = (lower: boolean) => {
    const start = margin + h * 0.65
    const end = margin + h * 0.40
    const edge = lower ? canvas.height : 0
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(0, edge)
    ctx.lineTo(canvas.width, edge)
    ctx.lineTo(canvas.width, end + (lower ? gap : -gap))
    ctx.lineTo(0, start + (lower ? gap : -gap))
    ctx.closePath()
    ctx.clip()
    ctx.globalAlpha = lower ? 0.83 : 1
    ctx.setTransform(1, 0, -shear, 1, inkLeft + (lower ? offset : 0), baseline)
    ctx.fillText(text, 0, 0)
    ctx.restore()
  }
  plane(false)
  plane(true)
  return canvas
}

export const SHRINK = 0.5

export function wordmarkWidth(w: number, h: number, aspect: number) {
  return Math.min(w * (w < 720 ? 0.84 : w < 1100 ? 0.76 : 0.68), h * 0.25 / Math.max(aspect, 0.05))
}

export function wordmarkCenterY(w: number, h: number, progress: number) {
  const open = w < 720 ? 0.12 : 0.105
  return h * (0.295 + (open - 0.295) * progress)
}
