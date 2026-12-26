import { useEffect, useRef } from 'react'
import { useReducedMotion } from './hooks'

type Pen = CanvasRenderingContext2D

function randomSource(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

function glow(ctx: Pen, x: number, y: number, radius: number, color: string) {
  const light = ctx.createRadialGradient(x, y, 0, x, y, radius)
  light.addColorStop(0, color)
  light.addColorStop(1, 'transparent')
  ctx.fillStyle = light
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
}

function paintNight(ctx: Pen, w: number, h: number, compact: boolean) {
  const random = randomSource(1729)
  ctx.fillStyle = '#ffe9b7'
  for (let i = 0; i < Math.min(620, w * h / 1700); i++) {
    const x = random() * w, y = random() * h * .8, r = .45 + random() ** 3 * 1.5
    ctx.globalAlpha = .15 + random() * .6
    ctx.fillRect(x, y, r, r)
    if (r > 1.77) {
      ctx.fillRect(x - 2, y + .6, 6, .6)
      ctx.fillRect(x + .6, y - 2, .6, 6)
    }
  }
  ctx.globalAlpha = 1
  if (compact) return
  const shore = Math.floor(h * .826)
  const scale = Math.min(h / 850, w / 900)
  for (let layer = 0; layer < 3; layer++) {
    ctx.beginPath()
    ctx.moveTo(0, shore)
    for (let x = 0; x <= w + 4; x += 4) {
      const distance = Math.abs(x / w - .5) * 2
      const ridge = Math.sin(x * .013 + layer * 34) * 16 + Math.sin(x * .035 + layer * 8) * 6
      ctx.lineTo(x, shore - scale * (28 - layer * 6 + distance * (98 - layer * 30 + ridge) + random() * 2))
    }
    ctx.lineTo(w, shore)
    ctx.fillStyle = ['#6a354a', '#4a2941', '#301e35'][layer]!
    ctx.fill()
  }
  const water = ctx.createLinearGradient(0, shore, 0, h)
  water.addColorStop(0, '#6e344a')
  water.addColorStop(.21, '#3b213a')
  water.addColorStop(1, '#160f26')
  ctx.fillStyle = water
  ctx.fillRect(0, shore, w, h - shore)
  for (let x = 0; x < w;) {
    const width = 4 + random() * 16
    const roof = shore - (4 + random() ** 3 * 26) * scale
    ctx.fillStyle = '#23172e'
    ctx.fillRect(x, roof, width + 1, shore - roof + 1)
    ctx.fillStyle = random() < .32 ? '#ff9f78' : '#ffdb94'
    if (random() < .7) {
      ctx.fillRect(x, shore - 2 - random() * 6 * scale, width * .2, 1.1)
      for (let n = 0; n < 16; n++) {
        const depth = random() ** 2
        ctx.globalAlpha = (1 - depth) * random() * .66
        ctx.fillRect(x + (random() - .5) * (4 + depth * 26), shore + 2 + depth * h * .16, 1 + random() * (3 + depth * 14), .7)
      }
      ctx.globalAlpha = 1
    }
    x += width
  }
}

function bloom(ctx: Pen, x: number, y: number, size: number, age: number, tint: string, seed: number) {
  if (age >= 1) return
  const random = randomSource(seed)
  const spread = 1 - Math.exp(-5 * age)
  const fade = Math.min(1, age * 14) * (1 - age ** 1.45)
  ctx.globalAlpha = fade
  glow(ctx, x, y, size * 1.4, tint + '22')
  glow(ctx, x, y, size * .3, tint + '53')
  const count = Math.min(185, Math.round(55 + size * .64))
  for (let i = 0; i < count; i++) {
    const angle = Math.PI * 2 * (i + random() * .7) / count
    const radius = size * (.45 + Math.sqrt(random()) * .55) * (i % 4 ? 1 : .43)
    const dx = Math.cos(angle) * radius, dy = Math.sin(angle) * radius
    const gravity = size * (.35 + random() * .38) * age ** 2
    const endX = x + dx * spread, endY = y + dy * spread + gravity
    const tail = Math.max(0, age - .1 - random() * .2)
    const previous = 1 - Math.exp(-5 * tail)
    ctx.lineWidth = .45 + random() * .9
    ctx.globalAlpha = fade * (.18 + random() * .65)
    ctx.strokeStyle = i % 4 ? tint : '#fff2b7'
    ctx.beginPath()
    ctx.moveTo(x + dx * previous, y + dy * previous + gravity * (tail / Math.max(.001, age)) ** 2)
    ctx.quadraticCurveTo(endX - dx * .05, endY - dy * .05 - gravity * .4, endX, endY)
    ctx.stroke()
    ctx.fillStyle = '#fff5d0'
    ctx.globalAlpha = fade * (.6 + .4 * Math.sin(age * 44 + i))
    const spark = random() * 1.7 + .7
    ctx.fillRect(endX, endY, spark, spark)
  }
  ctx.globalAlpha = 1
}

export function FestivalSky({ compact = false, still = false }: { compact?: boolean; still?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotion()
  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    let width = 0, height = 0, frame = 0, last = 0
    const backdrop = document.createElement('canvas')
    const moving = !compact && !still && !reduced
    function resize() {
      const ratio = Math.min(1.5, window.devicePixelRatio || 1)
      width = el!.clientWidth
      height = el!.clientHeight
      if (!width || !height) return
      backdrop.width = el!.width = Math.round(width * ratio)
      backdrop.height = el!.height = Math.round(height * ratio)
      const sky = backdrop.getContext('2d')!
      sky.scale(ratio, ratio)
      paintNight(sky, width, height, compact)
      ctx!.setTransform(ratio, 0, 0, ratio, 0, 0)
      draw(0)
    }
    function draw(time: number) {
      if (!width || !height) return
      const w = width, h = height
      const size = Math.min(w * .205, h * .235)
      const pen = ctx!
      pen.clearRect(0, 0, w, h)
      pen.drawImage(backdrop, 0, 0, w, h)
      pen.globalCompositeOperation = 'lighter'
      if (compact) {
        bloom(pen, w * .8, h * .46, Math.min(w * .17, h * .79), .34, '#ffd889', 19)
        bloom(pen, w * .61, h * .81, Math.min(w * .1, h * .42), .26, '#ff8973', 26)
      } else {
        bloom(pen, w * .09, h * .32, size, (time / 4400 + .32) % 1.32, '#ffb85f', 24)
        bloom(pen, w * .89, h * .24, size * .78, (time / 4600 + .5) % 1.15, '#ff8188', 31)
        bloom(pen, w * .82, h * .44, size * .47, (time / 4100 + .14) % 1.45, '#ffe49a', 53)
        bloom(pen, w * .19, h * .55, size * .36, (time / 3900 + .71) % 1.32, '#ff829b', 72)
      }
      pen.globalCompositeOperation = 'source-over'
    }
    function tick(time: number) {
      if (time - last >= 40) { draw(time); last = time }
      frame = requestAnimationFrame(tick)
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    if (moving) frame = requestAnimationFrame(tick)
    return () => { observer.disconnect(); cancelAnimationFrame(frame) }
  }, [compact, still, reduced])
  return <canvas className="festival-sky" aria-hidden="true" ref={canvas} />
}
