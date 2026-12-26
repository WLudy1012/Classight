export async function readBoardImage(file: File, kind: 'piece' | 'board') {
  if (file.size > 5 * 1024 * 1024) throw new Error('size')
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const matches = (offset: number, magic: number[]) => magic.every((value, index) => bytes[offset + index] === value)
  const png = matches(0, [137, 80, 78, 71, 13, 10, 26, 10])
  const jpeg = matches(0, [255, 216, 255])
  const webp = matches(0, [82, 73, 70, 70]) && matches(8, [87, 69, 66, 80])
  if (!png && !jpeg && !webp) throw new Error('format')
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const limit = kind === 'board' ? 1024 : 192
    const longEdge = Math.max(bitmap.width, bitmap.height)
    const shortEdge = Math.min(bitmap.width, bitmap.height)
    const side = Math.min(limit, kind === 'board' ? shortEdge : longEdge)
    canvas.width = canvas.height = side
    const context = canvas.getContext('2d')
    if (!context) throw new Error('canvas')
    const scale = side / (kind === 'board' ? shortEdge : longEdge)
    const width = bitmap.width * scale
    const height = bitmap.height * scale
    context.drawImage(bitmap, (side - width) / 2, (side - height) / 2, width, height)
    return canvas.toDataURL('image/webp', 0.89)
  } finally { bitmap.close() }
}
