import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { squareOf, type ChessboardProps } from 'gigaboard'
import { isApiError } from '@/shared/api'
import { errorMessage } from '@/shared/i18n'
import { Button, Select } from '@/shared/ui'
import { chess, type AnalysisResult, type Side } from './api'
import { PositionBoard } from './Board'
import { START_FEN, legalUci, position, replay, replayFens } from './rules'
import type { Words } from './words'

type Arrow = NonNullable<ChessboardProps['managedArrows']>[number]
type MoveQuality = 'best' | 'excellent' | 'good' | 'inaccuracy' | 'mistake' | 'blunder'
interface ReportEval {
  cpWhite: number | null
  mateWhite: number | null
  terminal: 'checkmate' | 'stalemate' | null
  bestMove: string | null
  winPct: number
}
interface GameReport {
  rootFen: string
  moves: string[]
  evals: ReportEval[]
  qualities: MoveQuality[]
}

const DEPTHS = [
  { value: 12, key: 'analysisDepthFast' },
  { value: 14, key: 'analysisDepthNormal' },
  { value: 16, key: 'analysisDepthDeep' },
] as const

function message(error: unknown) {
  return isApiError(error) && (error.status === 409 || error.code.startsWith('chess.engine_')) ? error.message : errorMessage(error)
}

function formatEval(cpWhite: number | null, mateWhite: number | null): string {
  if (mateWhite !== null) return mateWhite > 0 ? `#${mateWhite}` : `-#${Math.abs(mateWhite)}`
  const pawns = (cpWhite ?? 0) / 100
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(2)}`
}

function whiteWinPct(cpWhite: number | null, mateWhite: number | null, terminal: string | null, fen: string): number {
  if (terminal === 'checkmate') return fen.split(' ')[1] === 'w' ? 0 : 100
  if (terminal === 'stalemate') return 50
  if (mateWhite !== null) return mateWhite > 0 ? 100 : 0
  const cp = cpWhite ?? 0
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1)
}

function pvText(fen: string, pv: string[], startPly: number): string {
  const sans = replay(pv, fen).sans
  if (!sans.length) return pv[0] ?? ''
  return sans.map((san, index) => {
    const ply = startPly + index
    const number = Math.floor(ply / 2) + 1
    if (ply % 2 === 0) return `${number}. ${san}`
    return index === 0 ? `${number}... ${san}` : san
  }).join(' ')
}

function qualityFor(played: string, best: string | null, loss: number): MoveQuality {
  if (best && played === best) return 'best'
  if (loss >= 0.30) return 'blunder'
  if (loss >= 0.20) return 'mistake'
  if (loss >= 0.10) return 'inaccuracy'
  if (loss >= 0.05) return 'excellent'
  return 'good'
}

const QUALITY_SYMBOL: Record<MoveQuality, string> = {
  best: '★', excellent: '!', good: '✓', inaccuracy: '?!', mistake: '?', blunder: '??',
}

export function AnalysisPanel({ me, w }: { me?: string; w: Words }) {
  const [rootFen, setRootFen] = useState(START_FEN)
  const [moves, setMoves] = useState<string[]>([])
  const [cursor, setCursor] = useState(0)
  const [side, setSide] = useState<Side>('white')
  const [depth, setDepth] = useState(14)
  const [multiPv, setMultiPv] = useState(3)
  const [sourceKey, setSourceKey] = useState('start')
  const [sourceError, setSourceError] = useState('')
  const [loadingSource, setLoadingSource] = useState(false)
  const [fenInput, setFenInput] = useState('')
  const [fenError, setFenError] = useState('')
  const [copied, setCopied] = useState(false)
  const [report, setReport] = useState<GameReport | null>(null)
  const [reportProgress, setReportProgress] = useState<{ done: number; total: number } | null>(null)
  const reportAbort = useRef<AbortController | null>(null)

  const fens = useMemo(() => replayFens(moves, rootFen), [moves, rootFen])
  const currentFen = fens[Math.min(cursor, fens.length - 1)] ?? rootFen
  const legal = useMemo(() => legalUci(currentFen), [currentFen])
  const lastMove = cursor > 0 ? moves[cursor - 1] ?? '' : ''
  const sans = useMemo(() => replay(moves, rootFen).sans, [moves, rootFen])
  const totalMoves = moves.length

  const lobby = useQuery({
    queryKey: ['chess', 'analysis-games', me],
    queryFn: ({ signal }) => chess.lobby(signal),
    enabled: !!me, retry: false, staleTime: 15_000,
  })
  const imports = useQuery({
    queryKey: ['chess', 'analysis-imports', me],
    queryFn: ({ signal }) => chess.imports(signal),
    enabled: !!me, retry: false, staleTime: 30_000,
  })
  const analysis = useQuery({
    queryKey: ['chess', 'analysis', currentFen, depth, multiPv],
    queryFn: ({ signal }) => chess.analyze(currentFen, { depth, multiPv }, signal),
    enabled: legal.length > 0,
    retry: false, staleTime: 10 * 60_000, refetchOnWindowFocus: false,
  })

  useEffect(() => () => reportAbort.current?.abort(), [])
  useEffect(() => {
    reportAbort.current?.abort()
    setReport(null)
    setReportProgress(null)
  }, [rootFen, moves])

  const data: AnalysisResult | undefined = legal.length ? analysis.data : undefined
  const arrows = useMemo<Arrow[]>(() => {
    const uci = data?.bestMove
    if (!uci || uci.length < 4) return []
    const from = squareOf(uci.slice(0, 2))
    const to = squareOf(uci.slice(2, 4))
    if (from === null || to === null) return []
    return [{ from, to, color: 'rgba(40, 150, 92, 0.88)', managed: true } as Arrow]
  }, [data])
  const whitePct = data ? whiteWinPct(data.cpWhite, data.mateWhite, data.terminal, currentFen) : 50
  const topEval = data
    ? data.terminal === 'checkmate' ? w.analysisTerminalCheckmate
      : data.terminal === 'stalemate' ? w.analysisTerminalStalemate
        : formatEval(data.cpWhite, data.mateWhite)
    : '—'
  const qualityLabel: Record<MoveQuality, string> = {
    best: w.analysisBestMove, excellent: w.analysisExcellent, good: w.analysisGood,
    inaccuracy: w.analysisInaccuracy, mistake: w.analysisMistake, blunder: w.analysisBlunder,
  }

  function play(code: string) {
    const next = [...moves.slice(0, cursor), code]
    setMoves(next)
    setCursor(next.length)
  }
  function reset() {
    reportAbort.current?.abort()
    setRootFen(START_FEN)
    setMoves([])
    setCursor(0)
    setSide('white')
    setSourceKey('start')
    setSourceError('')
    setFenInput('')
    setFenError('')
  }
  function loadFen() {
    const value = fenInput.trim()
    if (!value) return
    if (!position(value)) { setFenError(w.analysisInvalidFen); return }
    reportAbort.current?.abort()
    setRootFen(value)
    setMoves([])
    setCursor(0)
    setSourceKey('start')
    setFenError('')
    setSourceError('')
  }
  async function loadSource() {
    if (loadingSource) return
    setSourceError('')
    if (sourceKey === 'start') { reset(); return }
    const [kind, id] = sourceKey.split(':', 2)
    if (!id) return
    setLoadingSource(true)
    try {
      const loadedMoves = kind === 'game'
        ? (await chess.watch(id, undefined, new AbortController().signal)).moves
        : (await chess.imported(id)).moves
      reportAbort.current?.abort()
      setRootFen(START_FEN)
      setMoves(loadedMoves)
      setCursor(0)
      setSide('white')
      setFenInput('')
      setFenError('')
    } catch (error) {
      setSourceError(message(error))
    } finally { setLoadingSource(false) }
  }
  async function copyFen() {
    try { await navigator.clipboard.writeText(currentFen); setCopied(true); window.setTimeout(() => setCopied(false), 1500) } catch { /* clipboard unavailable */ }
  }
  async function analyseGame() {
    if (!moves.length || reportProgress) return
    const controller = new AbortController()
    reportAbort.current = controller
    const total = moves.length + 1
    setSourceError('')
    setReportProgress({ done: 0, total })
    setReport(null)
    try {
      const evals: ReportEval[] = []
      for (let index = 0; index <= moves.length; index++) {
        const fen = fens[index] ?? rootFen
        const result = await chess.analyze(fen, { depth: 12, multiPv: 2 }, controller.signal)
        evals.push({
          cpWhite: result.cpWhite, mateWhite: result.mateWhite, terminal: result.terminal,
          bestMove: result.bestMove ?? result.lines[0]?.uci ?? null,
          winPct: whiteWinPct(result.cpWhite, result.mateWhite, result.terminal, fen),
        })
        setReportProgress({ done: index + 1, total })
      }
      const qualities: MoveQuality[] = []
      for (let index = 0; index < moves.length; index++) {
        const before = evals[index]!
        const after = evals[index + 1]!
        const whiteToMove = (fens[index]?.split(' ')[1] ?? 'w') === 'w'
        const beforeMover = whiteToMove ? before.winPct : 100 - before.winPct
        const afterMover = whiteToMove ? after.winPct : 100 - after.winPct
        qualities.push(qualityFor(moves[index]!, before.bestMove, Math.max(0, beforeMover - afterMover)))
      }
      setReport({ rootFen, moves: [...moves], evals, qualities })
    } catch (error) {
      if (!controller.signal.aborted) setSourceError(message(error))
    } finally {
      if (reportAbort.current === controller) reportAbort.current = null
      setReportProgress(null)
    }
  }

  const sourceOptions = lobby.data?.mine ?? []
  const importOptions = imports.data ?? []
  const graph = report && report.moves.length === moves.length && report.rootFen === rootFen ? report : null
  const qualityAt = (index: number): MoveQuality | undefined => graph?.qualities[index]
  const evalAt = (ply: number): ReportEval | undefined => graph?.evals[ply]

  return <section className="chess-analysis">
    <div className="chess-analysis__source chess-panel">
      <div className="chess-analysis__source-row">
        <label>{w.analysisSource}
          <Select value={sourceKey} onChange={e => setSourceKey(e.target.value)} aria-label={w.analysisSource}>
            <option value="start">{w.analysisStart}</option>
            {sourceOptions.length > 0 && <optgroup label={w.analysisLoadGame}>
              {sourceOptions.map(room => <option key={room.id} value={`game:${room.id}`}>{room.whiteName} {w.versus} {room.blackName ?? w.waiting}</option>)}
            </optgroup>}
            {importOptions.length > 0 && <optgroup label={w.analysisLoadImport}>
              {importOptions.map(game => <option key={game.id} value={`import:${game.id}`}>{game.whiteName} {w.versus} {game.blackName}</option>)}
            </optgroup>}
          </Select>
        </label>
        <Button variant="secondary" size="sm" loading={loadingSource} onClick={() => void loadSource()}>{w.analysisLoad}</Button>
        <Button variant="ghost" size="sm" onClick={reset}>{w.analysisReset}</Button>
      </div>
      <div className="chess-analysis__fen">
        <input aria-label={w.analysisLoadFen} placeholder={w.analysisFenPlaceholder} value={fenInput}
          onChange={e => { setFenInput(e.target.value); setFenError('') }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); loadFen() } }} />
        <Button variant="ghost" size="sm" onClick={loadFen}>{w.analysisLoadFen}</Button>
      </div>
      <p className="muted small">{fenError || w.analysisLoadFenHint}</p>
      {sourceError && <p role="alert" className="field__error">{sourceError}</p>}
    </div>

    <div className="chess-analysis__grid">
      <div className="chess-analysis__boardcol">
        <div className="analysis-board-wrap">
          <div className="analysis-evalbar" role="img" aria-label={`${w.analysisEvalWhite}: ${topEval}`}>
            <div className="analysis-evalbar__white" style={{ height: `${whitePct}%` }} />
            <span className="analysis-evalbar__value">{topEval}</span>
          </div>
          <div className="chess-board-wrap analysis-board">
            <PositionBoard fen={currentFen} ply={cursor} last={lastMove} side={side} w={w}
              legal={legal} submit={legal.length ? play : undefined} arrows={arrows} allowDrawingArrows />
          </div>
        </div>
        <div className="chess-analysis__controls">
          <Button size="sm" variant="ghost" disabled={cursor === 0} onClick={() => setCursor(Math.max(0, cursor - 1))}>{w.analysisUndo}</Button>
          <Button size="sm" variant="ghost" disabled={cursor >= totalMoves} onClick={() => setCursor(Math.min(totalMoves, cursor + 1))}>{w.analysisRedo}</Button>
          <Button size="sm" variant="ghost" onClick={() => setSide(side === 'white' ? 'black' : 'white')}>{w.analysisFlip}</Button>
          <Button size="sm" variant="ghost" onClick={() => void copyFen()}>{copied ? w.analysisCopied : w.analysisCopyFen}</Button>
        </div>
        <p className="muted small">{w.analysisMoveHint}</p>
        <p className="muted small">{w.analysisEvalHint}</p>

        <section className="chess-panel chess-analysis__moves">
          <div className="chess-panel__head"><h2>{w.moves}</h2>{!!totalMoves && <span className="chess-count">{Math.ceil(totalMoves / 2)}</span>}</div>
          <div className="analysis-movelist">
            <button type="button" className="analysis-move" aria-pressed={cursor === 0} onClick={() => setCursor(0)}>{w.start}</button>
            {Array.from({ length: Math.ceil(totalMoves / 2) }, (_, n) => {
              const i = n * 2
              return <span key={i} className="analysis-move-pair">
                <small>{n + 1}.</small>
                {[i, i + 1].map(index => index < totalMoves ? (
                  <button key={index} type="button" className="analysis-move" aria-pressed={cursor === index + 1}
                    data-quality={qualityAt(index)} title={qualityAt(index) ? qualityLabel[qualityAt(index)!] : undefined}
                    onClick={() => setCursor(index + 1)}>
                    {sans[index] ?? moves[index]}
                    {qualityAt(index) && <span className="analysis-move__mark" aria-hidden>{QUALITY_SYMBOL[qualityAt(index)!]}</span>}
                  </button>
                ) : <span key={index} />)}
              </span>
            })}
          </div>
          {totalMoves > 0 && <div className="analysis-report">
            {!reportProgress && <Button size="sm" variant="secondary" onClick={() => void analyseGame()}>{w.analysisAnalyzeGame}</Button>}
            {reportProgress && <>
              <span role="status" className="muted small">{w.analysisAnalyzingGame.replace('{{done}}', String(reportProgress.done)).replace('{{total}}', String(reportProgress.total))}</span>
              <Button size="sm" variant="ghost" onClick={() => reportAbort.current?.abort()}>{w.analysisCancel}</Button>
            </>}
            {graph && <p className="muted small">{w.analysisGameDone}</p>}
            {graph && <EvalGraph graph={graph} cursor={cursor} title={w.analysisEvalGraph} onPick={setCursor} />}
            {graph && <div className="analysis-quality-summary">
              {(['best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder'] as MoveQuality[]).map(quality => {
                const count = graph.qualities.filter(item => item === quality).length
                return count > 0 ? <span key={quality} data-quality={quality}>{qualityLabel[quality]} {count}</span> : null
              })}
            </div>}
            {evalAt(cursor) && <p className="muted small">{w.analysisEval}: {formatEval(evalAt(cursor)!.cpWhite, evalAt(cursor)!.mateWhite)}</p>}
          </div>}
        </section>
      </div>

      <aside className="chess-analysis__side">
        <section className="chess-panel chess-analysis__engine">
          <div className="chess-panel__head">
            <h2>{w.analysisLines}</h2>
            {data && <span className="chess-chip">{data.engine}</span>}
          </div>
          <div className="chess-analysis__settings">
            <label>{w.analysisDepth}
              <Select value={depth} onChange={e => setDepth(Number(e.target.value))} aria-label={w.analysisDepth}>
                {DEPTHS.map(item => <option key={item.value} value={item.value}>{w[item.key]}</option>)}
              </Select>
            </label>
            <label>{w.analysisMultiPv}
              <Select value={multiPv} onChange={e => setMultiPv(Number(e.target.value))} aria-label={w.analysisMultiPv}>
                {[1, 2, 3, 4].map(count => <option key={count} value={count}>{count}</option>)}
              </Select>
            </label>
          </div>
          {legal.length === 0 && <p className="muted">{w.analysisNoMoves}</p>}
          {legal.length > 0 && analysis.isFetching && <p role="status" className="muted">{w.analysisThinking}</p>}
          {analysis.isError && <p role="alert" className="field__error">{message(analysis.error)} <Button size="sm" onClick={() => void analysis.refetch()}>{w.retry}</Button></p>}
          {data && <div className="analysis-engine-info">
            <div className="analysis-eval-line"><strong>{data.terminal === 'checkmate' ? w.analysisTerminalCheckmate : data.terminal === 'stalemate' ? w.analysisTerminalStalemate : data.bestMove ?? '—'}</strong><span>{w.analysisDepth} {data.depth}</span></div>
            <p className="muted small">{w.analysisNodes}: {data.nodes.toLocaleString()} · {w.analysisTime}: {data.timeMs} ms · {w.analysisMultiPv}: {data.multiPv}</p>
            {data.lines.length === 0 && <p className="muted">{w.analysisNoMoves}</p>}
            <ol className="analysis-lines">
              {data.lines.map(line => <li key={line.rank} data-rank={line.rank}>
                <span className="analysis-lines__eval">{formatEval(line.cpWhite, line.mateWhite)}</span>
                <button type="button" className="analysis-lines__pv" onClick={() => play(line.uci)} title={w.analysisPlay}>
                  {pvText(currentFen, line.pv, cursor)}
                </button>
              </li>)}
            </ol>
            {data.lines.length > 0 && <p className="muted small">{w.analysisPlay}: {data.lines[0]?.uci}</p>}
          </div>}
        </section>
      </aside>
    </div>
  </section>
}

function EvalGraph({ graph, cursor, title, onPick }: { graph: GameReport; cursor: number; title: string; onPick: (ply: number) => void }) {
  const count = graph.evals.length
  if (count < 2) return null
  const points = graph.evals.map((item, index) => `${count === 1 ? 50 : (index / (count - 1)) * 100},${40 - Math.max(0, Math.min(100, item.winPct)) * 0.4}`)
  const current = graph.evals[Math.min(cursor, count - 1)]!
  return <div className="analysis-graph">
    <svg viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label={title} onClick={event => {
      const rect = event.currentTarget.getBoundingClientRect()
      const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
      onPick(Math.round(ratio * (count - 1)))
    }}>
      <line x1="0" y1="20" x2="100" y2="20" className="analysis-graph__mid" />
      <polyline points={points.join(' ')} className="analysis-graph__line" />
      <line x1={(Math.min(cursor, count - 1) / (count - 1)) * 100} y1="0" x2={(Math.min(cursor, count - 1) / (count - 1)) * 100} y2="40" className="analysis-graph__cursor" />
    </svg>
    <span className="analysis-graph__value">{formatEval(current.cpWhite, current.mateWhite)}</span>
  </div>
}
