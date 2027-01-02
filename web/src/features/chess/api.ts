import { del, get, post } from '@/shared/api/client'

export type Phase = 'waiting' | 'playing' | 'cancelled' | 'resigned' | 'checkmate' | 'stalemate' | 'moveLimit' | 'material' | 'repetition' | 'timeout'
export type Side = 'white' | 'black'
export interface Room {
  id: string
  whiteId: string
  blackId: string | null
  whiteName: string
  blackName: string | null
  status: Phase
  winner: Side | null
  initialSeconds: number
  incrementSeconds: number
  rated: boolean
  whiteRating: number
  blackRating: number
  updated: number
  botSide: 'white' | 'black' | null
  botLevel: number
}
export interface Game {
  room: Room
  revision: number
  fen: string
  inCheck: boolean
  legal: string[]
  moves: string[]
  canClaimDraw: boolean
  whiteTimeMs: number
  blackTimeMs: number
  lastMoveAt: number
  serverNow: number
  moveTimes: number[]
  initialSeconds: number
  incrementSeconds: number
  rated: boolean
}
export interface Rating {
  rating: number
  deviation: number
  volatility: number
  games: number
  wins: number
  losses: number
  draws: number
  peak: number
  rank?: number | null
}
export interface Lobby { live?: Room[]; open: Room[]; mine: Room[]; activeId: string | null; me: Rating }
export interface LeaderboardEntry { rank: number; userId: string; name: string; rating: number; deviation: number; games: number; wins: number; losses: number; draws: number }
export interface AntiCheatSide {
  score: number
  level: 'low' | 'medium' | 'high'
  topRate: number | null
  longestRun: number
  meanLoss: number | null
  averageMoveMs: number | null
  fastMoveRatio: number | null
  factors: string[]
}
export interface AntiCheatReport {
  score: number
  level: 'low' | 'medium' | 'high'
  white: AntiCheatSide
  black: AntiCheatSide
  moveTimesAvailable: boolean
}
export interface ReviewSide {
  samples: { ply: number; played: string; firstChoice: string; loss: number; gap: number; top: boolean }[]
  topRate: number | null
  meanLoss: number | null
  pattern: { longestRun: number; fraction: number; logLikelihoodRatio: number } | null
}
export interface Review { engine: string; depth: number; totalPlies: number; white: ReviewSide; black: ReviewSide; antiCheat: AntiCheatReport }
export interface Catalog { engineAvailable: boolean; games: { id: string; updated: number; whiteName: string; blackName: string }[] }
export interface ImportedGameSummary {
  id: string
  source: 'chesscom' | 'lichess' | 'pgn'
  externalId: string
  url: string | null
  whiteName: string
  blackName: string
  whiteRating: number | null
  blackRating: number | null
  result: string
  winner: Side | null
  status: string | null
  timeControl: string | null
  timeClass: string | null
  rated: boolean
  playedAt: number | null
  plies: number
  importedAt: number
}
export interface ImportedGameDetail extends ImportedGameSummary {
  moves: string[]
  finalFen: string
  pgn: string
}
export interface ImportResult { imported: number; skipped: number; games: ImportedGameSummary[] }

export interface CreateOptions { initialSeconds?: number; incrementSeconds?: number; rated?: boolean }
export interface BotOptions {
  engine: string | null
  levels: { level: number; skill: number; depth: number; moveTimeMs: number; available: boolean; engine?: string | null }[]
}
export interface AnalysisLine {
  rank: number
  uci: string
  pv: string[]
  cpWhite: number | null
  mateWhite: number | null
  depth: number
}
export interface AnalysisResult {
  engine: string
  fen: string
  depth: number
  multiPv: number
  terminal: 'checkmate' | 'stalemate' | null
  cpWhite: number | null
  mateWhite: number | null
  bestMove: string | null
  lines: AnalysisLine[]
  nodes: number
  nps: number
  timeMs: number
}

const base = '/plugins/chess/api'
const path = `${base}/games`
export const chess = {
  lobby: (signal: AbortSignal) => get<Lobby>(path, undefined, signal),
  rating: (signal?: AbortSignal) => get<Rating>(`${path}/rating`, undefined, signal),
  leaderboard: (signal?: AbortSignal) => get<LeaderboardEntry[]>(`${path}/leaderboard`, undefined, signal),
  reviews: (signal: AbortSignal) => get<Catalog>(`${path}/reviews`, undefined, signal),
  review: (id: string, signal: AbortSignal) => post<Review>(`${path}/${id}/review`, undefined, { signal }),
  screening: (id: string, signal: AbortSignal) => get<{ gameId: string; moveTimesAvailable: boolean; antiCheat: AntiCheatReport }>(`${path}/${id}/anti-cheat`, undefined, signal),
  create: (options: CreateOptions = {}) => post<Game>(path, undefined, { query: { initialSeconds: options.initialSeconds, incrementSeconds: options.incrementSeconds, rated: options.rated } }),
  createBot: (level: number, side: Side) => post<Game>(`${path}/bot`, { level, side }),
  botOptions: (signal: AbortSignal) => get<BotOptions>(`${path}/bot/options`, undefined, signal),
  analyze: (fen: string, options: { depth?: number; multiPv?: number } = {}, signal?: AbortSignal) =>
    post<AnalysisResult>(`${base}/analysis`, { fen, depth: options.depth, multiPv: options.multiPv }, { signal }),
  join: (id: string) => post<Game>(`${path}/${id}/join`),
  spectate: (id: string, after: number | undefined, signal: AbortSignal) => get<Game>(`${path}/${id}/spectate`, { after }, signal),
  watch: (id: string, after: number | undefined, signal: AbortSignal) => get<Game>(`${path}/${id}`, { after }, signal),
  play: (id: string, revision: number, move: string) => post<Game>(`${path}/${id}/move`, { revision, move }),
  leave: (id: string, revision: number) => post<Game>(`${path}/${id}/leave`, { revision }),
  draw: (id: string, revision: number) => post<Game>(`${path}/${id}/draw`, { revision }),

  imports: (signal?: AbortSignal) => get<ImportedGameSummary[]>(`${base}/imports`, undefined, signal),
  imported: (id: string, signal?: AbortSignal) => get<ImportedGameDetail>(`${base}/imports/${id}`, undefined, signal),
  removeImport: (id: string) => del(`${base}/imports/${id}`),
  importPgn: (pgn: string) => post<ImportResult>(`${base}/imports/pgn`, { pgn }),
  importChessCom: (username: string, max = 10) => post<ImportResult>(`${base}/imports/chesscom`, { username, max }),
  importLichess: (username: string, max = 10) => post<ImportResult>(`${base}/imports/lichess`, { username, max }),
}
