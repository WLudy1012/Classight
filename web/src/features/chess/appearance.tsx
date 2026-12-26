import { isValidElement, useMemo, useSyncExternalStore, type CSSProperties } from 'react'
import { pieceSets, type PieceRenderer } from 'gigaboard/pieces'
import { themes, type Theme, type ThemeName } from 'gigaboard/themes'
import { useAuth } from '@/features/auth/store'

const classight: Theme = {
  '--gb-sq-light': '#eae5cd',
  '--gb-sq-dark': '#748d7b',
  '--gb-last-move': 'rgba(251, 217, 92, 0.37)',
  '--gb-selected': 'rgba(237, 210, 97, 0.66)',
  '--gb-legal-target': 'rgba(38, 62, 52, 0.28)',
  '--gb-legal-target-capture': 'rgba(38, 62, 52, 0.55)',
  '--gb-check': 'radial-gradient(ellipse, rgba(231, 68, 54, 0.85), rgba(179, 45, 32, 0.25) 65%, transparent 78%)',
  '--gb-coord-light': '#425e50',
  '--gb-coord-dark': '#f4f1df',
}

export const boards = { classight, ...themes }
export const sets = { gigaDiagram: 'Giga Diagram', alpha: 'Alpha', cburnett: 'CBurnett', merida: 'Merida', neo: 'Neo' }
export type Appearance = {
  board: ThemeName | 'classight'
  pieces: keyof typeof sets
  coordinates: boolean
  light?: string
  dark?: string
  background?: string
  opacity: number
  overrides: Record<number, string>
}

export const defaults: Appearance = { board: 'classight', pieces: 'gigaDiagram', coordinates: true, opacity: 30, overrides: {} }
const changeEvent = 'classight:chess-appearance'

function subscribe(notify: () => void) {
  window.addEventListener(changeEvent, notify)
  window.addEventListener('storage', notify)
  return () => {
    window.removeEventListener(changeEvent, notify)
    window.removeEventListener('storage', notify)
  }
}

function read(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}

function decode(raw: string | null): Appearance {
  if (!raw) return defaults
  const validColor = (value: unknown) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
  const validImage = (value: unknown): value is string => typeof value === 'string' && /^data:image\/(webp|png);base64,[a-z0-9+/]+=*$/i.test(value)
  try {
    const saved = JSON.parse(raw)
    const overrides: Record<number, string> = {}
    for (let cell = 1; cell <= 12; cell++) {
      const image = saved.overrides?.[cell]
      if (validImage(image)) overrides[cell] = image
    }
    return {
      board: typeof saved.board === 'string' && Object.hasOwn(boards, saved.board) ? saved.board : defaults.board,
      pieces: typeof saved.pieces === 'string' && Object.hasOwn(sets, saved.pieces) ? saved.pieces : defaults.pieces,
      coordinates: saved.coordinates !== false,
      light: validColor(saved.light) ? saved.light : undefined,
      dark: validColor(saved.dark) ? saved.dark : undefined,
      background: validImage(saved.background) ? saved.background : undefined,
      opacity: Number.isInteger(saved.opacity) ? Math.max(0, Math.min(100, saved.opacity)) : defaults.opacity,
      overrides,
    }
  } catch { return defaults }
}

export function useAppearanceSettings() {
  const id = useAuth(s => s.user?.id)
  const key = 'classight.chess.appearance.v1.' + (id ?? 'guest')
  const raw = useSyncExternalStore(subscribe, () => read(key), () => null)
  const settings = useMemo(() => decode(raw), [raw])
  function save(next: Appearance) {
    if (next === defaults) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(next))
    window.dispatchEvent(new Event(changeEvent))
  }
  return { settings, save }
}

function pieceRenderer(settings: Appearance): PieceRenderer {
  if (settings.pieces === defaults.pieces && !Object.keys(settings.overrides).length) return pieceSets.gigaDiagram
  const base = pieceSets[settings.pieces]
  const images = Array.from({ length: 13 }, (_, cell) => {
    const args = { cell, square: 0 }
    const piece = base(args)
    const custom = settings.overrides[cell]
    const fallback = pieceSets.gigaDiagram(args)
    if (!isValidElement<{ src: string; alt: string; style: CSSProperties }>(piece) ||
        !isValidElement<{ src: string }>(fallback)) return piece
    return <img src={custom ?? piece.props.src} alt={piece.props.alt} draggable={false} style={piece.props.style} referrerPolicy="no-referrer"
      onError={event => {
        const img = event.currentTarget
        if (img.src !== fallback.props.src) img.src = fallback.props.src
      }} />
  })
  return ({ cell }) => images[cell] ?? null
}

export function boardProps(settings: Appearance) {
  const theme = { ...boards[settings.board] }
  const mix = settings.background ? Math.round(255 * (1 - settings.opacity / 100)).toString(16).padStart(2, '0') : ''
  for (const shade of ['light', 'dark'] as const) {
    const key = '--gb-sq-' + shade
    theme[key] = (settings[shade] ?? theme[key]!) + mix
    if (settings[shade] || settings.background) theme[key + '-image'] = 'none'
    if (settings[shade]) {
      const color = parseInt(settings[shade].slice(1), 16)
      const brightness = ((color >> 16) * 299 + ((color >> 8) & 255) * 587 + (color & 255) * 114) / 1000
      theme['--gb-coord-' + shade] = brightness < 140 ? '#ffffff' : '#161616'
    }
  }
  const style: CSSProperties | undefined = settings.background
    ? { backgroundImage: 'url("' + settings.background + '")', backgroundPosition: 'center', backgroundSize: 'cover' }
    : undefined
  return { theme, style, pieces: pieceRenderer(settings), showCoordinates: settings.coordinates }
}

export function useBoardAppearance() {
  const { settings } = useAppearanceSettings()
  return useMemo(() => boardProps(settings), [settings])
}
