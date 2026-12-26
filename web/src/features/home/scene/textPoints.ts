import { drawWordmark } from './wordmark'

export interface TextCloud {
  points: Float32Array
  normals: Float32Array
  tones: Float32Array
  aspect: number
}

export function sampleText(text: string, count: number): TextCloud {
  const canvas = drawWordmark(text, '#fff')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const W = canvas.width
  const H = canvas.height
  const fill: number[] = []
  const edge: number[] = []
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && data[(y * W + x) * 4 + 3]! > 128
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      if (!on(x, y)) continue
      const i = y * W + x
      fill.push(i)
      if (!on(x - 2, y) || !on(x + 2, y) || !on(x, y - 2) || !on(x, y + 2)) edge.push(i)
    }
  }

  const out = new Float32Array(count * 3)
  const normals = new Float32Array(count * 3)
  const tones = new Float32Array(count)
  const aspect = H / W
  const depth = Math.min(0.05, aspect * 0.3 + 0.012)

  for (let n = 0; n < count; n++) {
    const useEdge = edge.length > 0 && Math.random() < 0.16
    const src = useEdge ? edge : fill
    const i = src[(Math.random() * src.length) | 0] ?? 0
    const px = (i % W) + Math.random() - 0.5
    const py = Math.floor(i / W) + Math.random() - 0.5
    out[n * 3] = (px - W / 2) / W
    out[n * 3 + 1] = -(py - H / 2) / W
    const zr = (Math.random() + Math.random() - 1)
    const tone = Math.min(1, (255 - data[i * 4 + 3]!) / 43)
    tones[n] = tone
    out[n * 3 + 2] = depth * (zr * 0.5 - tone * 0.26)
    const x = i % W
    const y = Math.floor(i / W)
    const nx = Number(on(x - 3, y)) - Number(on(x + 3, y))
    const ny = Number(on(x, y + 3)) - Number(on(x, y - 3))
    const nz = 0.45 + Math.abs(zr) * 0.55
    const length = Math.hypot(nx, ny, nz)
    normals[n * 3] = nx / length
    normals[n * 3 + 1] = ny / length
    normals[n * 3 + 2] = nz / length
  }
  return { points: out, normals, tones, aspect }
}
