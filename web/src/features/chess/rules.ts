/**
 * Lichess-compatible rules layer, backed by the MIT-licensed gigachess `chessops`
 * implementation (same API surface as lichess-org/chessops: FEN, SAN, UCI, legal moves).
 * The server stays authoritative; this module is used for local rule checks, SAN notation
 * and replaying imported games.
 */
import {
  Chess,
  INITIAL_FEN,
  makeFen,
  makeSan,
  makeUci,
  parseFen,
  parseUci,
  squareRank,
  type Move,
  type Role,
  type Square,
} from 'gigachess/chessops'

export const START_FEN = INITIAL_FEN

export function position(fen: string): Chess | undefined {
  try {
    const setup = parseFen(fen)
    if (!setup.isOk) return undefined
    const parsed = Chess.fromSetup(setup.value)
    return parsed.isOk ? parsed.value : undefined
  } catch {
    return undefined
  }
}

function expand(pos: Chess, from: Square, to: Square): Move[] {
  const cell = pos.board.get(from)
  const promoting = cell?.role === 'pawn' && (squareRank(to) === 0 || squareRank(to) === 7)
  if (!promoting) return [{ from, to }]
  return (['queen', 'rook', 'bishop', 'knight'] as Role[]).map((promotion) => ({ from, to, promotion }))
}

// chessops encodes castling as "king takes own rook" (e1h1); the server and standard UCI use the
// king's destination (e1g1). Translate at the boundary so both notations stay consistent.
const FROM_CHESSOPS: Record<string, string> = { e1h1: 'e1g1', e1a1: 'e1c1', e8h8: 'e8g8', e8a8: 'e8c8' }
const TO_CHESSOPS: Record<string, string> = { e1g1: 'e1h1', e1c1: 'e1a1', e8g8: 'e8h8', e8c8: 'e8a8' }

function parseServerMove(pos: Chess, uci: string): Move | undefined {
  const direct = parseUci(uci)
  if (direct && pos.isLegal(direct)) return direct
  const alias = direct && 'from' in direct && pos.board.get(direct.from)?.role === 'king' ? TO_CHESSOPS[uci] : undefined
  if (alias) {
    const mapped = parseUci(alias)
    if (mapped && pos.isLegal(mapped)) return mapped
  }
  return undefined
}

export function serverUci(uci: string, king: boolean): string {
  return king ? FROM_CHESSOPS[uci] ?? uci : uci
}

/** Legal moves in UCI notation (promotions carry a trailing q/r/b/n, castling is e1g1 style). */
export function legalUci(fen: string): string[] {
  const pos = position(fen)
  if (!pos) return []
  const out: string[] = []
  for (const [from, destinations] of pos.allDests()) {
    for (const to of destinations) {
      for (const move of expand(pos, from, to)) {
        if (pos.isLegal(move)) out.push(serverUci(makeUci(move), pos.board.get(from)?.role === 'king'))
      }
    }
  }
  return out
}

export function sanFor(fen: string, uci: string): string | undefined {
  const pos = position(fen)
  if (!pos) return undefined
  const move = parseServerMove(pos, uci)
  if (!move) return undefined
  return makeSan(pos, move)
}

export interface MoveRecord {
  uci: string
  san: string
}

/** Replay a server UCI move list; returns FEN before every move, the resulting FENs and SAN notation. */
export function replay(moves: readonly string[], startFen = START_FEN): { fens: string[]; sans: string[] } {
  const pos = position(startFen)
  if (!pos) return { fens: [startFen], sans: [] }
  const fens = [makeFen(pos.toSetup())]
  const sans: string[] = []
  for (const uci of moves) {
    const move = parseServerMove(pos, uci)
    if (!move) break
    sans.push(makeSan(pos, move))
    pos.play(move)
    fens.push(makeFen(pos.toSetup()))
  }
  return { fens, sans }
}

/** Position after `ply` moves of the game (0 = start, fens.length - 1 = final). */
export function replayFens(moves: readonly string[], startFen = START_FEN): string[] {
  return replay(moves, startFen).fens
}

/** Final position of a move list, tolerating illegal trailing data by stopping at the last legal move. */
export function finalFen(moves: readonly string[], startFen = START_FEN): string {
  const fens = replayFens(moves, startFen)
  return fens[fens.length - 1] ?? startFen
}

export function isPlayable(fen: string, uci: string): boolean {
  return sanFor(fen, uci) !== undefined
}
