import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { Chessboard, algebraicOf, squareOf, unpackMove, useBoardSlice, useChessGame, type ChessboardProps, type PackedMove, type PieceRenderer } from 'gigaboard'
import { BOARD_CELL_BK, BOARD_CELL_WK } from 'gigaboard/core'
import { useReducedMotion } from '@/shared/hooks'
import type { Game, Side } from './api'
import { useBoardAppearance } from './appearance'
import { serverUci } from './rules'
import type { Words } from './words'

const promo = ['', 'n', 'b', 'r', 'q'] as const
const duration = 230
const manualMotion = { durationMs: 0 }

type Position = { fen: string; ply: number; last: string }
type Preview = Position & { revision: number; until: number }
type BoardProps = {
  game: Game
  side: Side
  enabled: boolean
  onMove: (move: string) => void | Promise<unknown>
  w: Words
}

function glide(root: HTMLElement, from: string, to: string, side: Side) {
  const piece = root.querySelector<HTMLElement>(`[data-piece-square="${to}"]`)
  if (!piece?.animate) return
  const step = side === 'white' ? 100 : -100
  const dx = (from.charCodeAt(0) - to.charCodeAt(0)) * step
  const dy = (Number(to[1]) - Number(from[1])) * step
  piece.getAnimations?.().forEach(animation => animation.cancel())
  piece.animate(
    [{ transform: `translate(${dx}%, ${dy}%)`, zIndex: 2 }, { transform: 'translate(0, 0)', zIndex: 2 }],
    { duration, easing: 'cubic-bezier(.23,.72,.35,1)' },
  )
}

type PositionBoardProps = Position & {
  side: Side
  w: Words
  legal?: string[]
  submit?: (code: string, fen: string) => void
  arrows?: ChessboardProps['managedArrows']
  allowDrawingArrows?: boolean
}

export function PositionBoard({ fen, ply, last, side, w, legal, submit, arrows, allowDrawingArrows = false }: PositionBoardProps) {
  const [initial] = useState(fen)
  const model = useChessGame({ fen: initial })
  const appearance = useBoardAppearance()
  const pieces = useCallback<PieceRenderer>(args => appearance.pieces(args), [appearance.pieces])
  const cells = useBoardSlice(model, snapshot => snapshot.board)
  const previous = useRef({ ply, last, cells })
  const frame = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()

  useLayoutEffect(() => {
    // Gigaboard commits clicked moves before the server replies and skips its own animation for drops.
    if (cells !== model.getSnapshot().board) return
    const prior = previous.current
    previous.current = { ply, last, cells }
    const root = frame.current
    if (!root || reduced || Math.abs(ply - prior.ply) !== 1) return
    const forward = ply > prior.ply
    const move = forward ? last : prior.last
    if (!move) return
    const from = move.slice(0, 2)
    const to = move.slice(2, 4)
    const source = squareOf(from)
    if (source === null || squareOf(to) === null) return
    const animate = (a: string, b: string) => glide(root, forward ? a : b, forward ? b : a, side)
    animate(from, to)
    const king = (forward ? prior.cells : cells)[source]
    if ((king === BOARD_CELL_WK || king === BOARD_CELL_BK) && Math.abs(from.charCodeAt(0) - to.charCodeAt(0)) === 2) {
      const short = to[0] === 'g'
      animate((short ? 'h' : 'a') + from[1], (short ? 'f' : 'd') + from[1])
    }
  }, [model, cells, ply, last, side, reduced])

  function play(move: PackedMove) {
    const { from, to, promo: promotion } = unpackMove(move)
    const code = serverUci(algebraicOf(from) + algebraicOf(to) + promo[promotion]!, model.lastAnimations[0]?.kind === 'castle')
    if (!submit || !legal?.includes(code)) {
      model.load(fen)
      return
    }
    submit(code, model.engine.fen())
  }

  return <div ref={frame} className="chess-board-frame">
    <Chessboard
      {...appearance}
      pieces={pieces}
      game={model}
      positionFen={fen}
      managedArrows={arrows}
      orientation={side}
      ariaLabel={w.board}
      ranksPosition="left"
      showLegalTargets="rings"
      showCheckHighlight
      highlightLastMove={false}
      allowDrag={!!submit}
      allowDrawingArrows={allowDrawingArrows}
      allowPremove={false}
      viewOnly={!submit}
      animation={manualMotion}
      sound={false}
      canDragPiece={({ square }) => !!legal?.some(move => move.startsWith(algebraicOf(square)))}
      onMove={play}
      renderSquare={({ index }) => {
        const square = algebraicOf(index)
        if (square !== last.slice(0, 2) && square !== last.slice(2, 4)) return null
        return <div className="chess-last-move" style={{ background: 'var(--gb-last-move)' }} aria-hidden="true" />
      }}
    />
  </div>
}

export function Board({ game, side, enabled, onMove, w }: BoardProps) {
  const [preview, setPreview] = useState<Preview>()
  const reduced = useReducedMotion()
  useLayoutEffect(() => {
    if (!preview || game.revision === preview.revision) return
    const confirmed = game.moves[preview.ply - 1] === preview.last
    const delay = confirmed && !reduced ? preview.until - performance.now() : 0
    if (delay <= 0) {
      setPreview(undefined)
      return
    }
    const timer = window.setTimeout(() => setPreview(undefined), delay)
    return () => window.clearTimeout(timer)
  }, [game.revision, game.moves, preview, reduced])

  function submit(code: string, fen: string) {
    const next = { fen, ply: game.moves.length + 1, last: code, revision: game.revision, until: performance.now() + duration }
    setPreview(next)
    void Promise.resolve(onMove(code)).catch(() => setPreview(current => current === next ? undefined : current))
  }

  return <div className="chess-board-wrap">
    <PositionBoard fen={preview?.fen ?? game.fen} ply={preview?.ply ?? game.moves.length}
      last={preview?.last ?? game.moves.at(-1) ?? ''} side={side} w={w}
      legal={game.legal} submit={enabled && !preview ? submit : undefined} />
  </div>
}
