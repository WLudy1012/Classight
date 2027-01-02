import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { squareOf, type ChessboardProps } from 'gigaboard'
import { isApiError } from '@/shared/api'
import { errorMessage } from '@/shared/i18n'
import { Button, Select } from '@/shared/ui'
import { chess, type AnalysisResult, type Side } from './api'
import { PositionBoard } from './Board'
import { MoveTimeline, Transport } from './MoveTimeline'
import { START_FEN, legalUci, position, replay, sanFor } from './rules'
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

function numbered(sans: string[], startPly: number): string {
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
  return loss < 0.05 ? 'excellent' : 'good'
}

const QUALITY_SYMBOL: Record<MoveQuality, string> = {
  best: '★', excellent: '!', good: '✓', inaccuracy: '?!', mistake: '?', blunder: '??',
}

function startPly(fen: string) {
  const fields = fen.split(' ')
  return 2 * (Number(fields[5] || 1) - 1) + Number(fields[1] === 'b')
}

interface RecordSource {
  moves: string[]
  title: string
  result: string
}

async function readSource(key: string, w: Words, signal: AbortSignal): Promise<RecordSource> {
  const [kind, id] = key.split(':')
  if (!id || !/^[\w-]+$/.test(id) || !kind || !['game', 'watch', 'import'].includes(kind)) throw new Error(w.invalidRecord)
  let record: RecordSource
  if (kind === 'import') {
    const game = await chess.imported(id, signal)
    record = { moves: game.moves, title: game.whiteName + ' · ' + game.blackName, result: game.result }
  } else {
    const game = await (kind === 'watch' ? chess.spectate : chess.watch)(id, undefined, signal)
    const room = game.room
    if (['playing', 'waiting', 'cancelled'].includes(room.status)) throw new Error(w.sourceUnavailable)
    record = { moves: game.moves, title: room.whiteName + ' · ' + room.blackName,
      result: room.winner === 'white' ? '1-0' : room.winner === 'black' ? '0-1' : '1/2-1/2' }
  }
  if (replay(record.moves).sans.length !== record.moves.length) throw new Error(w.invalidRecord)
  return record
}

function exportGame(fen: string, sans: string[], result: string) {
  const setup = fen === START_FEN ? '' : '[SetUp "1"]\n[FEN "' + fen + '"]\n'
  const score = ['1-0', '0-1', '1/2-1/2'].includes(result) ? result : '*'
  const pgn = '[Event "Classight"]\n[Result "' + score + '"]\n' + setup + '\n' + numbered(sans, startPly(fen)) + ' ' + score + '\n'
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([pgn], { type: 'application/x-chess-pgn' }))
  link.download = 'classight.pgn'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

type Pane = 'engine' | 'report' | 'load'
const empty: RecordSource = { moves: [], title: '', result: '*' }

export function AnalysisPanel({ me, w, initialSource }: { me?: string; w: Words; initialSource?: string | null }) {
  const [rootFen, setRootFen] = useState(START_FEN)
  const [source, setSource] = useState(empty)
  const [moves, setMoves] = useState<string[]>([])
  const [branch, setBranch] = useState<{ moves: string[]; cursor: number; report: GameReport | null }>()
  const [cursor, setCursor] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [side, setSide] = useState<Side>('white')
  const [depth, setDepth] = useState(14)
  const [multiPv, setMultiPv] = useState(3)
  const [arrow, setArrow] = useState(true)
  const [pane, setPane] = useState<Pane>('engine')
  const [sourceKey, setSourceKey] = useState('start')
  const [sourceError, setSourceError] = useState('')
  const [requested, setRequested] = useState(initialSource)
  const [fenInput, setFenInput] = useState('')
  const [copyStatus, setCopyStatus] = useState('')
  const [report, setReport] = useState<GameReport | null>(null)
  const [reportError, setReportError] = useState('')
  const [progress, setProgress] = useState<number | null>(null)
  const reportAbort = useRef<AbortController | null>(null)
  const cache = useRef(new Map<string, ReportEval>())
  const { fens, sans } = useMemo(() => replay(moves, rootFen), [moves, rootFen])
  const currentFen = fens[cursor] ?? rootFen
  const legal = useMemo(() => legalUci(currentFen), [currentFen])
  const terminal = legal.length ? null : position(currentFen)?.isCheck() ? 'checkmate' : 'stalemate'
  const loading = !!requested
  const total = moves.length
  const lobby = useQuery({
    queryKey: ['chess', 'lobby', me], queryFn: ({ signal }) => chess.lobby(signal),
    enabled: !!me && pane === 'load', retry: false, staleTime: 10_000,
  })
  const imports = useQuery({
    queryKey: ['chess', 'imports', me], queryFn: ({ signal }) => chess.imports(signal),
    enabled: !!me && pane === 'load', retry: false, staleTime: 10_000,
  })
  const analysis = useQuery({
    queryKey: ['chess', 'analysis', me, currentFen, depth, multiPv],
    queryFn: ({ signal }) => chess.analyze(currentFen, { depth, multiPv }, signal),
    enabled: !loading && !playing && !terminal && progress === null && pane === 'engine',
    retry: false, staleTime: 10 * 60_000, refetchOnWindowFocus: false,
  })

  function cancelReport() {
    reportAbort.current?.abort()
    reportAbort.current = null
    setProgress(null)
  }
  function replaceLine(next: string[], ply: number, saved: GameReport | null = null) {
    cancelReport()
    setPlaying(false)
    setMoves(next)
    setCursor(ply)
    setReport(saved)
    setReportError('')
  }
  function load(fen: string, record = empty) {
    replaceLine(record.moves, 0)
    setRequested(null)
    setRootFen(fen)
    setSource(record)
    setBranch(undefined)
    setSide('white')
    setSourceError('')
    setFenInput('')
    setPane('engine')
  }
  useEffect(() => {
    if (!requested) return
    const controller = new AbortController()
    readSource(requested, w, controller.signal).then(record => {
      if (!controller.signal.aborted) load(START_FEN, record)
    }).catch(error => {
      if (controller.signal.aborted) return
      setSourceError(error instanceof Error && !isApiError(error) ? error.message : message(error))
      setRequested(null)
      setPane('load')
    })
    return () => controller.abort()
  }, [requested, w])
  useEffect(() => () => reportAbort.current?.abort(), [])
  function pick(ply: number) {
    setPlaying(false)
    setCursor(Math.max(0, Math.min(total, ply)))
  }
  useEffect(() => {
    if (!playing) return
    if (cursor >= total) { setPlaying(false); return }
    const timer = window.setTimeout(() => setCursor(cursor + 1), 1100)
    return () => window.clearTimeout(timer)
  }, [playing, cursor, total])
  useEffect(() => {
    function navigate(event: KeyboardEvent) {
      if (event.altKey || event.metaKey || event.ctrlKey || event.defaultPrevented || document.querySelector('[role="dialog"], dialog[open]')) return
      if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest('input, select, textarea, [role="slider"], .chess-board-frame'))) return
      const next = { ArrowLeft: cursor - 1, ArrowRight: cursor + 1, Home: 0, End: total }[event.key]
      if (next === undefined) return
      event.preventDefault()
      pick(next)
    }
    window.addEventListener('keydown', navigate)
    return () => window.removeEventListener('keydown', navigate)
  }, [cursor, total])

  function play(code: string) {
    if (loading || !legal.includes(code)) return
    if (moves[cursor] === code) { pick(cursor + 1); return }
    if (!branch && (cursor < total || source.moves.length || report)) setBranch({ moves, cursor, report })
    replaceLine([...moves.slice(0, cursor), code], cursor + 1)
    setPane('engine')
  }
  function previewLine(pv: string[]) {
    if (loading || !pv.length || replay(pv, currentFen).sans.length !== pv.length) return
    if (!branch) setBranch({ moves, cursor, report })
    replaceLine([...moves.slice(0, cursor), ...pv], cursor + 1)
    setPlaying(true)
  }
  function loadFen() {
    const value = fenInput.trim()
    if (!position(value)) { setSourceError(w.analysisInvalidFen); return }
    setSourceKey('start')
    load(replay([], value).fens[0]!)
  }
  async function copyFen() {
    try { await navigator.clipboard.writeText(currentFen); setCopyStatus(w.analysisCopied) }
    catch { setCopyStatus(w.copyFailed) }
    window.setTimeout(() => setCopyStatus(''), 1700)
  }
  async function analyseGame() {
    if (!total || reportAbort.current) return
    const controller = new AbortController()
    reportAbort.current = controller
    setPane('report')
    setPlaying(false)
    setReportError('')
    setProgress(0)
    try {
      const evals: ReportEval[] = []
      for (const fen of fens) {
        let item = cache.current.get(fen)
        if (!item) {
          const result = await chess.analyze(fen, { depth: 12, multiPv: 2 }, controller.signal)
          if (controller.signal.aborted) return
          item = {
            cpWhite: result.cpWhite, mateWhite: result.mateWhite, terminal: result.terminal,
            bestMove: result.bestMove ?? result.lines[0]?.uci ?? null,
            winPct: whiteWinPct(result.cpWhite, result.mateWhite, result.terminal, fen),
          }
          cache.current.set(fen, item)
        }
        evals.push(item)
        setProgress(evals.length)
      }
      const qualities = moves.map((move, index) => {
        const before = evals[index]!
        const sign = fens[index]!.split(' ')[1] === 'w' ? 1 : -1
        const loss = sign * (before.winPct - evals[index + 1]!.winPct) / 100
        return qualityFor(move, before.bestMove, loss)
      })
      setReport({ evals, qualities })
    } catch (error) {
      if (!controller.signal.aborted) setReportError(message(error))
    } finally {
      if (reportAbort.current === controller) {
        reportAbort.current = null
        setProgress(null)
      }
    }
  }

  const data: AnalysisResult | undefined = !terminal && !loading && pane === 'engine' ? analysis.data : undefined
  const score = data ?? report?.evals[cursor]
  const best = score?.bestMove
  const arrows = useMemo<Arrow[]>(() => {
    if (!arrow || !best || !legal.includes(best)) return []
    const from = squareOf(best.slice(0, 2))
    const to = squareOf(best.slice(2, 4))
    if (from === null || to === null) return []
    return [{ from, to, color: 'rgba(26, 144, 103, 0.88)', managed: true } as Arrow]
  }, [best, arrow, legal])
  const pct = whiteWinPct(score?.cpWhite ?? null, score?.mateWhite ?? null, terminal, currentFen)
  const topEval = terminal === 'checkmate' ? w.analysisTerminalCheckmate
    : terminal === 'stalemate' ? w.analysisTerminalStalemate
      : score ? formatEval(score.cpWhite, score.mateWhite) : '—'
  const qualityLabel: Record<MoveQuality, string> = {
    best: w.analysisBestMove, excellent: w.analysisExcellent, good: w.analysisGood,
    inaccuracy: w.analysisInaccuracy, mistake: w.analysisMistake, blunder: w.analysisBlunder,
  }
  const marks = report?.qualities.map(quality => ({ quality, label: qualityLabel[quality], symbol: QUALITY_SYMBOL[quality] }))
  const mistakes = report?.qualities.flatMap((q, i) => ['blunder', 'mistake', 'inaccuracy'].includes(q) ? [i + 1] : []) ?? []
  const previousBest = report?.evals[cursor - 1]?.bestMove
  const mine = lobby.data?.mine.filter(room => !['waiting', 'playing', 'cancelled'].includes(room.status)) ?? []
  const turn = currentFen.split(' ')[1] === 'w' ? 'white' : 'black'
  const panes = { engine: w.analysisEngine, report: w.report, load: w.selectSource }
  const currentMark = marks?.[cursor - 1]
  const activeTitle = source.title || (rootFen === START_FEN ? w.analysisTitle : 'FEN')
  return <section className="chess-analysis" aria-label={w.analysisTitle}>
    <div className="analysis-stage">
      <div className="analysis-stage__head">
        <strong title={activeTitle}>{activeTitle}</strong>
        {branch && <Button variant="ghost" size="sm" onClick={() => {
          replaceLine(branch.moves, branch.cursor, branch.report)
          setBranch(undefined)
        }}>{w.mainLine}</Button>}
        <span><i className="chess-color" data-white={turn === 'white' || undefined} /> {terminal ? topEval : w[turn] + ' ' + w.turn}</span>
      </div>
      <div className="analysis-board-wrap">
        <div className="analysis-evalbar" data-side={side} role="img" aria-label={w.analysisEvalWhite + ' ' + topEval} title={w.analysisEvalHint}>
          <div style={{ height: pct + '%' }} /><b>{topEval}</b>
        </div>
        <PositionBoard fen={currentFen} ply={cursor} last={moves[cursor - 1] ?? ''} side={side} w={w}
          legal={legal} submit={legal.length && !loading ? play : undefined} arrows={arrows} allowDrawingArrows />
      </div>
      <div className="analysis-actions">
        <Transport cursor={cursor} total={total} pick={pick} w={w} playing={playing} toggle={() => {
          if (cursor === total) setCursor(0)
          setPlaying(!playing)
        }} />
        <Button size="sm" variant="ghost" onClick={() => setSide(side === 'white' ? 'black' : 'white')}>{w.analysisFlip}</Button>
      </div>
    </div>

    <aside className="analysis-dock">
      <div className="analysis-tabs" role="group" aria-label={w.analysisTitle}>
        {(['engine', 'report', 'load'] as const).map(key =>
          <button key={key} type="button" aria-pressed={pane === key} onClick={() => setPane(key)}>{panes[key]}</button>)}
      </div>
      <div className="analysis-content" key={pane}>
        {loading ? <p role="status">{w.loading}</p> : pane === 'load' ? <>
          <p className="muted small">{w.sourceHint}</p>
          <div className="analysis-input">
            <Select value={sourceKey} onChange={e => setSourceKey(e.target.value)} aria-label={w.analysisSource}>
              <option value="start">{w.analysisStart}</option>
              {mine.length > 0 && <optgroup label={w.analysisLoadGame}>
                {mine.map(room => <option key={room.id} value={'game:' + room.id}>{room.whiteName} {w.versus} {room.blackName} · {new Date(room.updated).toLocaleDateString(w.language)}</option>)}
              </optgroup>}
              {!!imports.data?.length && <optgroup label={w.analysisLoadImport}>
                {imports.data.map(game => <option key={game.id} value={'import:' + game.id}>{game.whiteName} {w.versus} {game.blackName} · {game.result}</option>)}
              </optgroup>}
            </Select>
            <Button variant="secondary" size="sm" onClick={() => sourceKey === 'start' ? load(START_FEN) : setRequested(sourceKey)}>{w.analysisLoad}</Button>
          </div>
          {(lobby.isError || imports.isError) && <p role="alert">{message(lobby.error ?? imports.error)} <Button size="sm" onClick={() => { void lobby.refetch(); void imports.refetch() }}>{w.retry}</Button></p>}
          <div className="analysis-input">
            <input aria-label={w.analysisLoadFen} placeholder={w.analysisFenPlaceholder} value={fenInput} maxLength={200}
              onChange={e => { setFenInput(e.target.value); setSourceError('') }} onKeyDown={e => { if (e.key === 'Enter') loadFen() }} />
            <Button variant="secondary" size="sm" onClick={loadFen}>{w.analysisLoadFen}</Button>
          </div>
          {sourceError && <p role="alert" className="field__error">{sourceError}</p>}
          <div className="chess-actions">
            <Button size="sm" onClick={() => void copyFen()}>{copyStatus || w.analysisCopyFen}</Button>
            <Button size="sm" disabled={!total} onClick={() => exportGame(rootFen, sans, branch ? '*' : source.result)}>{w.exportPgn}</Button>
            <Button size="sm" variant="ghost" onClick={() => { setSourceKey('start'); load(START_FEN) }}>{w.analysisReset}</Button>
          </div>
          <p className="muted small">{w.moveHint}</p>
        </> : pane === 'engine' ? <>
          <div className="analysis-score">
            <strong>{topEval}</strong>
            <span>{!terminal && score && (pct > 55 ? w.whiteEdge : pct < 45 ? w.blackEdge : w.equal)}</span>
            <small>{data && data.engine + ' · ' + w.depth + ' ' + data.depth}</small>
          </div>
          <div className="analysis-settings">
            <Select value={depth} onChange={e => setDepth(Number(e.target.value))} aria-label={w.analysisDepth}>
              {DEPTHS.map(item => <option key={item.value} value={item.value}>{w[item.key]}</option>)}
            </Select>
            <Select value={multiPv} onChange={e => setMultiPv(Number(e.target.value))} aria-label={w.analysisMultiPv}>
              {[1, 2, 3, 4, 5].map(count => <option key={count} value={count}>{w.analysisMultiPv} {count}</option>)}
            </Select>
            <label title={w.showArrow}><input type="checkbox" checked={arrow} onChange={e => setArrow(e.target.checked)} aria-label={w.showArrow} /> ↗</label>
          </div>
          {terminal ? <p>{w.analysisNoMoves}</p>
            : analysis.isFetching ? <p role="status">{w.analysisThinking}</p>
              : analysis.isError ? <p role="alert" className="field__error">{message(analysis.error)} <Button size="sm" onClick={() => void analysis.refetch()}>{w.retry}</Button></p>
                : !data && <p className="muted small">{playing ? w.autoPlay : w.analysisWaiting}</p>}
          {data && <>
            <ol className="analysis-lines">
              {data.lines.map(line => {
                const text = numbered(replay(line.pv, currentFen).sans, startPly(currentFen)) || line.uci
                return <li key={line.rank}>
                  <strong>{formatEval(line.cpWhite, line.mateWhite)}</strong>
                  <button type="button" onClick={() => play(line.uci)} title={w.analysisPlay + ' · ' + text}>{text}</button>
                  {line.pv.length > 1 && <button type="button" className="analysis-preview" title={w.previewLine}
                    aria-label={w.previewLine + ' ' + line.rank} onClick={() => previewLine(line.pv)}>▶</button>}
                </li>
              })}
            </ol>
            <small className="muted">{w.analysisNodes} {data.nodes.toLocaleString()} · {data.timeMs} ms</small>
          </>}
          <p className="muted small">{w.analysisMoveHint}</p>
        </> : <>
          {progress !== null ? <>
            <div className="analysis-actions">
              <span role="status">{w.analysisAnalyzingGame.replace('{{done}}', String(progress)).replace('{{total}}', String(total + 1))}</span>
              <Button size="sm" variant="ghost" onClick={cancelReport}>{w.analysisCancel}</Button>
            </div>
            <progress value={progress} max={total + 1} />
          </> : report ? <>
            <div className="analysis-actions">
              <strong>{w.analysisEvalGraph}</strong>
              {mistakes.length ? <Button size="sm" onClick={() => pick(mistakes.find(p => p > cursor) ?? mistakes[0]!)}>{w.nextError} · {mistakes.length}</Button> : <small>{w.noErrors}</small>}
            </div>
            <EvalGraph graph={report} cursor={cursor} title={w.analysisEvalGraph} onPick={pick} />
            <div className="analysis-summary">
              {(Object.keys(qualityLabel) as MoveQuality[]).map(q => {
                const steps = report.qualities.flatMap((item, i) => item === q ? [i + 1] : [])
                return <button key={q} type="button" data-quality={q} disabled={!steps.length}
                  onClick={() => pick(steps.find(p => p > cursor) ?? steps[0]!)}>{qualityLabel[q]} <b>{steps.length}</b></button>
              })}
            </div>
            {currentMark && <p data-quality={currentMark.quality}>{sans[cursor - 1]} · <b>{currentMark.label}</b>
              {previousBest && <> · {w.analysisBest} {sanFor(fens[cursor - 1]!, previousBest) ?? previousBest}</>}</p>}
          </> : <>
            <strong>{w.analysisNoAnalysis}</strong>
            <p className="muted">{w.reportHint}</p>
            <Button size="sm" variant="primary" disabled={!total} onClick={() => void analyseGame()}>{w.analysisAnalyzeGame}</Button>
          </>}
          {reportError && <p role="alert" className="field__error">{reportError}</p>}
        </>}
      </div>
      <div className="analysis-record-head">
        <strong>{branch ? w.variation : w.moves}</strong><small>{cursor} / {total}</small>
        {pane !== 'report' && <Button size="sm" disabled={!total || loading} variant="ghost"
          onClick={() => report || progress !== null ? setPane('report') : void analyseGame()}>
          {report ? w.report : progress !== null ? progress + ' / ' + (total + 1) : w.analysisAnalyzeGame}
        </Button>}
      </div>
      <MoveTimeline sans={sans} start={startPly(rootFen)} cursor={cursor} pick={pick} w={w} marks={marks} />
    </aside>
  </section>
}

function EvalGraph({ graph, cursor, title, onPick }: { graph: GameReport; cursor: number; title: string; onPick: (ply: number) => void }) {
  const total = graph.evals.length - 1
  const points = graph.evals.map((item, i) => (i / total * 100) + ',' + (100 - item.winPct)).join(' ')
  const x = cursor / total * 100
  return <div className="analysis-graph">
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <polygon points={'0,100 ' + points + ' 100,100'} />
      <path d="M0 50H100" />
      <polyline points={points} />
      <line x1={x} y1="0" x2={x} y2="100" />
    </svg>
    <input type="range" min={0} max={total} value={cursor} onChange={e => onPick(Number(e.target.value))} aria-label={title} />
  </div>
}
