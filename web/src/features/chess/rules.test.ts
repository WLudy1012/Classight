import { describe, expect, it } from 'vitest'
import { finalFen, legalUci, replay } from './rules'

describe('lichess-compatible rules layer (chessops API via gigachess)', () => {
  it('generates the twenty opening moves and applies SAN move records', () => {
    expect(legalUci('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')).toHaveLength(20)
    const { sans, fens } = replay(['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6', 'h5f7'])
    expect(sans).toEqual(['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7#'])
    expect(fens).toHaveLength(8)
    expect(sans.at(-1)).toBe('Qxf7#')
  })

  it('validates castling and promotion with UCI endings', () => {
    // White can castle kingside after the f1/g1 squares are clear.
    const castling = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4'
    expect(legalUci(castling)).toContain('e1g1')
    const promotion = '8/4P3/8/8/8/8/k7/4K3 w - - 0 1'
    expect(legalUci(promotion)).toEqual(expect.arrayContaining(['e7e8q', 'e7e8r', 'e7e8b', 'e7e8n']))
    const { sans } = replay(['e7e8q'], promotion)
    expect(sans).toEqual(['e8=Q'])
  })

  it('stops at the first illegal move and reports the final legal position', () => {
    const { sans, fens } = replay(['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7'])
    expect(sans).toHaveLength(7)
    expect(fens).toHaveLength(8)
    expect(finalFen(['e2e4', 'e7e5', 'e2e4'])).toBe('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2')
  })

  it('keeps a non-king move from e1 to a corner in ordinary UCI', () => {
    const fen = '7k/8/8/8/8/8/2K5/4R3 w - - 0 1'
    expect(legalUci(fen)).toEqual(expect.arrayContaining(['e1a1', 'e1h1', 'e1c1', 'e1g1']))
  })
})
