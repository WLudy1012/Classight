import { useEffect, useRef } from 'react'
import type { Words } from './words'

type Navigation = { cursor: number; total: number; pick: (ply: number) => void; w: Words }

export function Transport({ cursor, total, pick, w, playing, toggle }: Navigation & { playing?: boolean; toggle?: () => void }) {
  return <div className="chess-transport" role="group" aria-label={w.moves}>
    <button type="button" title={w.firstMove} aria-label={w.firstMove} disabled={!cursor} onClick={() => pick(0)}>«</button>
    <button type="button" title={w.prevMove} aria-label={w.prevMove} disabled={!cursor} onClick={() => pick(cursor - 1)}>‹</button>
    {toggle && <button type="button" title={playing ? w.pause : w.autoPlay} aria-label={playing ? w.pause : w.autoPlay} disabled={!total} onClick={toggle}>{playing ? 'Ⅱ' : '▶'}</button>}
    <button type="button" title={w.nextMove} aria-label={w.nextMove} disabled={cursor >= total} onClick={() => pick(cursor + 1)}>›</button>
    <button type="button" title={w.lastMove} aria-label={w.lastMove} disabled={cursor >= total} onClick={() => pick(total)}>»</button>
  </div>
}

export function MoveTimeline({ sans, cursor, pick, w, start = 0, marks }: Omit<Navigation, 'total'> & {
  sans: string[]; start?: number; marks?: { quality: string; label: string; symbol: string }[]
}) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = list.current
    if (el && cursor === 0) el.scrollTop = 0
    const active = el?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!el || !active) return
    const offset = active.getBoundingClientRect().top - el.getBoundingClientRect().top
    if (offset < 0 || offset + active.offsetHeight > el.clientHeight) el.scrollTop += offset - el.clientHeight / 2
  }, [cursor, start])
  if (!sans.length) return <p className="muted chess-empty">{w.noMoves}</p>
  return <div className="move-timeline" ref={list}>
    {Array.from({ length: Math.ceil((sans.length + start % 2) / 2) }, (_, n) => {
      const first = 2 * n - start % 2
      return <div key={n}>
        <small>{Math.floor(start / 2) + n + 1}.</small>
        {[first, first + 1].map(i => {
          const mark = marks?.[i]
          return sans[i] ? <button key={i} type="button" aria-pressed={cursor === i + 1} onClick={() => pick(i + 1)}
            data-quality={mark?.quality} title={mark?.label}>
            {sans[i]}{mark && <b aria-hidden="true">{mark.symbol}</b>}
          </button> : <span key={i} />
        })}
      </div>
    })}
  </div>
}
