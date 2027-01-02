import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { initI18n, setLanguage } from '@/shared/i18n'
import { AnalysisPanel } from './AnalysisPanel'
import { chess } from './api'
import { START_FEN } from './rules'
import { useWords } from './words'

function Panel() {
  const w = useWords()
  return <AnalysisPanel me="user-1" w={w} />
}

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><Panel /></QueryClientProvider>)
}

beforeEach(() => {
  initI18n()
  setLanguage('zh')
  vi.spyOn(chess, 'lobby').mockResolvedValue({ open: [], mine: [], activeId: null, me: { rating: 1500, deviation: 350, volatility: 0.06, games: 0, wins: 0, losses: 0, draws: 0, peak: 1500, rank: null } })
  vi.spyOn(chess, 'imports').mockResolvedValue([])
})
afterEach(() => vi.restoreAllMocks())

it('analyses the starting position, shows engine candidates and plays a candidate move', async () => {
  const result = {
    engine: 'Stockfish 19', fen: START_FEN, depth: 14, multiPv: 3, terminal: null, cpWhite: 25, mateWhite: null, bestMove: 'e2e4',
    lines: [
      { rank: 1, uci: 'e2e4', pv: ['e2e4', 'e7e5', 'g1f3'], cpWhite: 25, mateWhite: null, depth: 14 },
      { rank: 2, uci: 'd2d4', pv: ['d2d4', 'd7d5', 'c2c4'], cpWhite: 18, mateWhite: null, depth: 14 },
    ],
    nodes: 123456, nps: 900000, timeMs: 140,
  }
  const analyze = vi.spyOn(chess, 'analyze').mockResolvedValue(result)
  renderPanel()
  expect(await screen.findByText(/1\. e4 e5 2\. Nf3/)).toBeInTheDocument()
  expect(screen.getByText(/Stockfish 19/)).toBeInTheDocument()
  expect(screen.getAllByText('+0.25').length).toBeGreaterThan(0)
  expect(analyze).toHaveBeenCalledWith(START_FEN, { depth: 14, multiPv: 3 }, expect.any(AbortSignal))
  fireEvent.click(screen.getByRole('button', { name: /1\. e4 e5 2\. Nf3/ }))
  await waitFor(() => expect(analyze).toHaveBeenCalledTimes(2))
  expect(analyze.mock.calls[1]![0]).toMatch(/^rnbqkbnr\/pppppppp\/8\/8\/4P3\/8\/PPPP1PPP\/RNBQKBNR b KQkq/)
  expect(await screen.findByRole('button', { name: 'e4' })).toBeInTheDocument()
})
