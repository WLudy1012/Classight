import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Board, PositionBoard } from './Board'
import { finalFen } from './rules'
import type { Game } from './api'
import type { Words } from './words'

const game: Game = {
  room: { id: 'room', whiteId: 'me', blackId: 'you', whiteName: 'Me', blackName: 'You', status: 'playing', winner: null, initialSeconds: 600, incrementSeconds: 0, rated: true, whiteRating: 1500, blackRating: 1500, updated: 0, botSide: null, botLevel: 0 },
  revision: 3,
  fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  inCheck: false,
  legal: ['e2e3', 'e2e4'],
  moves: [],
  canClaimDraw: false,
  whiteTimeMs: 600000,
  blackTimeMs: 600000,
  lastMoveAt: 0,
  serverNow: 0,
  moveTimes: [],
  initialSeconds: 600,
  incrementSeconds: 0,
  rated: true,
}

const words = { board: 'Board' } as Words

const originalAnimation = HTMLElement.prototype.animate
afterEach(() => {
  cleanup()
  HTMLElement.prototype.animate = originalAnimation
})

function recordMotion() {
  const squares: string[] = []
  HTMLElement.prototype.animate = function () {
    if (this.dataset.pieceSquare) squares.push(this.dataset.pieceSquare)
    return {} as Animation
  }
  return squares
}

function click(square: string) {
  fireEvent.click(document.querySelector(`[data-square="${square}"]`)!)
}

describe('gigaboard chess board', () => {
  it('renders the server position as an accessible grid', () => {
    render(<Board game={game} side="white" enabled onMove={() => {}} w={words} />)
    expect(screen.getByRole('grid', { name: 'Board' })).toBeInTheDocument()
    expect(screen.getAllByRole('gridcell')).toHaveLength(64)
  })

  it('is read-only while the game is not on your turn', () => {
    render(<Board game={game} side="black" enabled={false} onMove={() => {}} w={words} />)
    expect(screen.getByRole('grid', { name: 'Board' })).toBeInTheDocument()
    expect(screen.getAllByRole('gridcell')).toHaveLength(64)
  })

  it.each([
    ['white', 'e1', 'g1', 'g1', 'f1'],
    ['white', 'e1', 'a1', 'c1', 'd1'],
    ['black', 'e8', 'h8', 'g8', 'f8'],
    ['black', 'e8', 'c8', 'c8', 'd8'],
  ] as const)('submits a single %s castle from %s to %s and moves both pieces', (side, from, target, king, rook) => {
    const fen = `r3k2r/8/8/8/8/8/8/R3K2R ${side[0]} KQkq - 0 1`
    const send = vi.fn()
    const motion = recordMotion()
    render(<Board game={{ ...game, fen, legal: [from + king] }} side={side} enabled onMove={send} w={words} />)
    click(from)
    click(target)
    expect(send).toHaveBeenCalledExactlyOnceWith(from + king)
    expect(motion).toEqual([king, rook])
  })

  it('keeps the local move visible before a bundled engine reply', async () => {
    const moves = ['e2e4', 'e7e5']
    const motion = recordMotion()
    const { rerender } = render(<Board game={game} enabled onMove={() => {}} side="white" w={words} />)
    click('e2')
    click('e4')
    const next = { ...game, moves, revision: game.revision + 2, fen: finalFen(moves) }
    rerender(<Board game={next} enabled onMove={() => {}} side="white" w={words} />)
    expect(motion).toEqual(['e4'])
    await waitFor(() => expect(motion).toEqual(['e4', 'e5']))
  })

  it('restores the authoritative position after rejection', async () => {
    render(<Board game={game} enabled onMove={() => Promise.reject(new Error('conflict'))} side="white" w={words} />)
    click('e2')
    click('e4')
    await waitFor(() => expect(document.querySelector('[data-piece-square="e2"]')).toBeInTheDocument())
    expect(document.querySelector('[data-piece-square="e4"]')).toBeNull()
  })

  it('animates both directions in a read-only replay', () => {
    const fen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1'
    const motion = recordMotion()
    const start = <PositionBoard fen={fen} last="" ply={0} side="white" w={words} />
    const { rerender } = render(start)
    rerender(<PositionBoard fen={finalFen(['e1g1'], fen)} last="e1g1" ply={1} side="white" w={words} />)
    rerender(start)
    expect(motion).toEqual(['g1', 'f1', 'e1', 'h1'])
  })
})
