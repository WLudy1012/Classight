import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuth } from '@/features/auth/store'
import { initI18n, setLanguage } from '@/shared/i18n'

const api = vi.hoisted(() => ({
  lobby: vi.fn(),
  leaderboard: vi.fn(),
  imports: vi.fn(),
  imported: vi.fn(),
  create: vi.fn(),
  createBot: vi.fn(),
  botOptions: vi.fn(),
  join: vi.fn(),
  watch: vi.fn(),
  play: vi.fn(),
  leave: vi.fn(),
  draw: vi.fn(),
  reviews: vi.fn(),
  review: vi.fn(),
  screening: vi.fn(),
  importPgn: vi.fn(),
  importChessCom: vi.fn(),
  importLichess: vi.fn(),
  removeImport: vi.fn(),
}))
vi.mock('./api', () => ({ chess: api }))
vi.mock('./Board', () => ({ Board: () => <div data-testid="board" />, chessTheme: {} }))

import ChessPage from './ChessPage'

const room = {
  id: 'room-1', whiteId: 'other', blackId: 'me', whiteName: '陈知远', blackName: '林一舟', status: 'waiting', winner: null,
  initialSeconds: 300, incrementSeconds: 3, rated: true, whiteRating: 1680, blackRating: 1500, updated: 1,
}
const rating = { rating: 1620, deviation: 78, volatility: 0.06, games: 12, wins: 7, losses: 4, draws: 1, peak: 1650, rank: 3 }

function open(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/center/chess" element={<ChessPage />} /></Routes>
  </MemoryRouter></QueryClientProvider>)
}

beforeEach(() => {
  initI18n()
  setLanguage('zh')
  useAuth.setState({ status: 'authenticated', user: { id: 'me', username: 'student', displayName: '林一舟', realName: '林一舟', bio: '', roles: ['同学'], permissions: ['chess.play', 'chess.review'], createdAt: '2026-01-01', version: 1 } })
  api.lobby.mockResolvedValue({ open: [room], mine: [], activeId: null, me: rating })
  api.botOptions.mockResolvedValue({ engine: 'Fairy-Stockfish', levels: [
    { level: 2, skill: -5, depth: 5, moveTimeMs: 100, available: true },
    { level: 3, skill: -1, depth: 5, moveTimeMs: 150, available: true },
  ] })
  api.leaderboard.mockResolvedValue([{ rank: 1, userId: 'x', name: '棋王', rating: 1900, deviation: 40, games: 30, wins: 25, losses: 5, draws: 0 }])
  api.imports.mockResolvedValue([])
  api.reviews.mockResolvedValue({ engineAvailable: true, games: [] })
  api.watch.mockResolvedValue({
    room: { ...room, status: 'checkmate', winner: 'white', blackId: 'me', updated: 2, botSide: null, botLevel: 0 }, revision: 9,
    fen: 'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4', inCheck: true, legal: [], moves: ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6', 'h5f7'],
    canClaimDraw: false, whiteTimeMs: 600000, blackTimeMs: 585000, lastMoveAt: 1000, serverNow: 2000, moveTimes: [1000, 2000, 1000, 2000, 1000, 2000, 1000], initialSeconds: 600, incrementSeconds: 0, rated: true,
  })
  api.createBot.mockResolvedValue({
    room: { ...room, id: 'room-1', status: 'playing', botSide: 'white', botLevel: 3, whiteId: '00000000-0000-0000-0000-000000000000', whiteName: 'AI · Lv.3', blackId: 'me', blackName: '林一舟' }, revision: 2,
  })
})
afterEach(cleanup)

describe('chess lobby and match', () => {
  it('shows rating, time controls, open challenges and the leaderboard', async () => {
    open('/center/chess')
    expect(await screen.findByRole('heading', { name: '国际象棋', level: 1 })).toBeInTheDocument()
    expect(await screen.findByText('我的棋力')).toBeInTheDocument()
    expect(screen.getAllByText('1620').length).toBeGreaterThan(0)
    expect(screen.getByText('棋王')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '执黑应战' })).toBeInTheDocument()
    expect(screen.getAllByText(/5\+3/).length).toBeGreaterThan(0)
    expect(screen.getByRole('group', { name: '用时' })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: '国际象棋页面导航' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '对局导入' })).not.toBeInTheDocument()
  })

  it('opens import and review as their own pages', async () => {
    open('/center/chess')
    await screen.findByText('我的棋力')
    fireEvent.click(screen.getByRole('button', { name: '对局导入' }))
    expect(await screen.findByRole('heading', { name: '对局导入' })).toBeInTheDocument()
    expect(await screen.findByText('还没有导入的对局')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'chess.com' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '复盘' }))
    expect(await screen.findByRole('heading', { name: '公平竞赛复核' })).toBeInTheDocument()
    expect(await screen.findByText('暂无已结束的双人棋局。')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '大厅' }))
    expect(await screen.findByText('我的棋力')).toBeInTheDocument()
  })

  it('starts a human-vs-computer game with the chosen level and colour', async () => {
    open('/center/chess')
    await screen.findByText('我的棋力')
    expect(screen.getByText('人机对战')).toBeInTheDocument()
    await screen.findByRole('option', { name: '等级 3' })
    fireEvent.change(screen.getByLabelText('难度'), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: '我执黑' }))
    fireEvent.click(screen.getByRole('button', { name: '开始人机对战' }))
    await waitFor(() => expect(api.createBot).toHaveBeenCalledWith(3, 'white'))
  })

  it('only offers levels supported by the installed engine', async () => {
    api.botOptions.mockResolvedValue({ engine: 'Stockfish', levels: [
      { level: 1, skill: -9, depth: 5, moveTimeMs: 50, available: false },
      { level: 4, skill: 3, depth: 5, moveTimeMs: 200, available: true },
    ] })
    open('/center/chess')
    expect(await screen.findByRole('option', { name: '等级 1' })).toBeDisabled()
    expect(screen.getByLabelText('难度')).toHaveValue('4')
    expect(screen.getByText(/Skill 3/)).toHaveTextContent('200 ms')
  })

  it('renders clocks, ratings and SAN notation during a match', async () => {
    open('/center/chess?game=room-1')
    await waitFor(() => expect(screen.getByText('Qxf7#')).toBeInTheDocument())
    expect(screen.getByText('陈知远')).toBeInTheDocument()
    expect(screen.getByText('林一舟')).toBeInTheDocument()
    expect(screen.getByLabelText('白方用时')).toHaveTextContent('10:00')
    expect(screen.getByLabelText('黑方用时')).toHaveTextContent('9:45')
    expect(screen.getByText(/白方 胜/)).toBeInTheDocument()
  })
})
