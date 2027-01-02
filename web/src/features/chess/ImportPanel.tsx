import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isApiError } from '@/shared/api'
import { errorMessage, formatDate } from '@/shared/i18n'
import { Button, Dialog, Field, Input, Select, StateView, Textarea, toast } from '@/shared/ui'
import { chess, type ImportedGameDetail, type ImportedGameSummary } from './api'
import { PositionBoard } from './Board'
import { replay } from './rules'
import type { Words } from './words'

type Source = 'chesscom' | 'lichess' | 'pgn'

function resultLabel(game: ImportedGameSummary, w: Words): string {
  if (game.result === '1/2-1/2') return w.resultDraw
  if (game.result === '1-0' || game.result === '0-1') return game.result
  return w.resultUnknown
}

function clockLabel(seconds: number, increment: number, w: Words): string {
  if (seconds <= 0) return w.noClock
  const base = seconds < 60 ? `${seconds}${w.seconds}` : seconds % 60 === 0 ? `${seconds / 60}${w.minutes}` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  return increment > 0 ? `${base}+${increment}` : base
}

function Replay({ detail, w }: { detail: ImportedGameDetail; w: Words }) {
  const { fens, sans } = useMemo(() => replay(detail.moves), [detail.moves])
  const [ply, setPly] = useState(0)
  const total = sans.length
  const at = Math.max(0, Math.min(ply, total))
  return <div className="chess-replay">
    <div className="chess-replay__players">
      <span><i className="chess-color" data-white />{detail.whiteName}{detail.whiteRating ? ` (${detail.whiteRating})` : ''}</span>
      <span><i className="chess-color" />{detail.blackName}{detail.blackRating ? ` (${detail.blackRating})` : ''}</span>
    </div>
    <div className="chess-replay__board">
      <PositionBoard fen={fens[at]!} ply={at} last={detail.moves[at - 1] ?? ''} side="white" w={w} />
    </div>
    <div className="chess-replay__controls">
      <Button size="sm" variant="ghost" disabled={at === 0} onClick={() => setPly(0)}>{w.start}</Button>
      <Button size="sm" icon="arrowLeft" disabled={at === 0} onClick={() => setPly(at - 1)}>{w.prev}</Button>
      <span className="muted small num">{w.moveNumber.replace('{{n}}', String(at))} / {total}</span>
      <Button size="sm" iconRight="arrowRight" disabled={at >= total} onClick={() => setPly(at + 1)}>{w.next}</Button>
      <Button size="sm" variant="ghost" disabled={at >= total} onClick={() => setPly(total)}>{w.end}</Button>
    </div>
    <ol className="chess-replay__moves">{sans.map((san, index) => <li key={index} aria-current={index + 1 === at}>
      <button type="button" onClick={() => setPly(index + 1)}><small>{Math.floor(index / 2) + 1}{index % 2 === 0 ? '.' : '…'}</small> {san}</button>
    </li>)}</ol>
  </div>
}

export function ImportPanel({ me, w, onAnalyze }: { me?: string; w: Words; onAnalyze?: (id: string) => void }) {
  const qc = useQueryClient()
  const [source, setSource] = useState<Source>('chesscom')
  const [username, setUsername] = useState('')
  const [pgn, setPgn] = useState('')
  const [max, setMax] = useState('10')
  const [viewing, setViewing] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const list = useQuery({ queryKey: ['chess', 'imports', me], queryFn: ({ signal }) => chess.imports(signal), retry: false })
  const detail = useQuery({ queryKey: ['chess', 'import', viewing], queryFn: ({ signal }) => chess.imported(viewing!, signal), enabled: !!viewing, retry: false, staleTime: Infinity })
  const invalidate = () => void qc.invalidateQueries({ queryKey: ['chess', 'imports'] })
  const run = useMutation({
    mutationFn: async () => {
      if (source === 'pgn') return chess.importPgn(pgn)
      const count = Math.max(1, Math.min(20, Number(max) || 10))
      return source === 'chesscom' ? chess.importChessCom(username.trim(), count) : chess.importLichess(username.trim(), count)
    },
    onSuccess: (result) => {
      invalidate()
      toast.success(result.imported ? w.importedCount.replace('{{imported}}', String(result.imported)).replace('{{skipped}}', String(result.skipped)) : w.importedNone)
    },
  })
  const remove = useMutation({
    mutationFn: (id: string) => chess.removeImport(id),
    onSuccess: () => { setDeleting(null); invalidate() },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const error = run.error
  const canImport = source === 'pgn' ? !!pgn.trim() : username.trim().length > 0
  return <div className="chess-import-page">
    <section className="chess-panel chess-import__form-panel">
      <div className="chess-panel__head"><h2>{w.importTitle}</h2></div>
      <div className="chess-import__tabs" role="tablist" aria-label={w.importTitle}>
        {(['chesscom', 'lichess', 'pgn'] as Source[]).map(key => <button key={key} type="button" role="tab" aria-selected={source === key}
          onClick={() => { setSource(key); run.reset() }}>{sourceLabel(key, w)}</button>)}
      </div>
      <form className="chess-import__form" onSubmit={(event) => { event.preventDefault(); if (canImport && !run.isPending) run.mutate() }}>
        {source === 'pgn' ? <Field label={w.importPgn}>
          <Textarea rows={7} value={pgn} onChange={e => setPgn(e.target.value)} placeholder={w.importPgnPlaceholder} maxLength={512 * 1024} />
        </Field> : <>
          <Field label={`${w.importUsername} · ${sourceLabel(source, w)}`}>
            <Input value={username} onChange={e => setUsername(e.target.value)} placeholder={w.importUsernamePlaceholder} maxLength={50} autoComplete="off" />
          </Field>
          <Field label={w.importMax}>
            <Select value={max} onChange={e => setMax(e.target.value)} aria-label={w.importMax}>
              {['1', '5', '10', '20'].map(n => <option key={n} value={n}>{n}</option>)}
            </Select>
          </Field>
        </>}
        <Button type="submit" variant="primary" loading={run.isPending} disabled={!canImport}>{run.isPending ? w.importing : w.importAction}</Button>
      </form>
      {error && <p role="alert" className="field__error">{isApiError(error) ? error.message : errorMessage(error)}</p>}
    </section>
    <section className="chess-panel chess-import__list-panel">
      <div className="chess-panel__head"><h2>{w.importedList}</h2>{!!list.data?.length && <span className="chess-count">{list.data.length}</span>}</div>
      {list.isPending ? <p role="status" className="muted">{w.loading}</p>
        : list.isError ? <StateView icon="alert" title={errorMessage(list.error)} action={<Button size="sm" onClick={() => void list.refetch()}>{w.retry}</Button>} />
        : !list.data?.length ? <div className="chess-empty-state"><p className="muted">{w.noImports}</p></div>
        : <ul className="chess-imports">{list.data.map(game => <li key={game.id}>
          <span className="chess-imports__main">
            <strong>{game.whiteName} {w.versus} {game.blackName}</strong>
            <span className="chess-chips">
              <span className="chess-chip">{sourceLabel(game.source, w)}</span>
              <span className="chess-chip">{resultLabel(game, w)}</span>
              <span className="chess-chip">{game.plies} {w.ply.toLowerCase()}</span>
              {game.timeControl && <span className="chess-chip">{game.timeControl}</span>}
              {game.playedAt && <span className="muted small">{formatDate(new Date(game.playedAt).toISOString(), { dateStyle: 'medium' })}</span>}
            </span>
          </span>
          <span className="row-actions">
            {onAnalyze && <Button size="sm" variant="ghost" onClick={() => onAnalyze(game.id)}>{w.analysisTitle}</Button>}
            <Button size="sm" variant="secondary" onClick={() => setViewing(game.id)}>{w.replay}</Button>
            <Button size="sm" variant="ghost" icon="trash" iconOnly aria-label={w.deleteImport} onClick={() => setDeleting(game.id)} />
          </span>
        </li>)}</ul>}
    </section>
    <Dialog open={!!viewing} onClose={() => setViewing(null)} size="lg" title={`${w.replay}${detail.data ? ` · ${detail.data.whiteName} ${w.versus} ${detail.data.blackName}` : ''}`}>
      {detail.isError ? <StateView icon="alert" title={errorMessage(detail.error)} action={<Button size="sm" onClick={() => void detail.refetch()}>{w.retry}</Button>} />
        : detail.data ? <Replay detail={detail.data} w={w} /> : <p role="status">{w.loadingGame}</p>}
    </Dialog>
    <Dialog open={!!deleting} onClose={() => setDeleting(null)} title={w.deleteImport} footer={<>
      <Button variant="secondary" onClick={() => setDeleting(null)}>{w.close}</Button>
      <Button variant="danger" loading={remove.isPending} onClick={() => deleting && remove.mutate(deleting)}>{w.deleteImport}</Button>
    </>}><p>{w.importDeleteConfirm}</p></Dialog>
  </div>
}

function sourceLabel(source: string, w: Words) { return w.source[source] ?? source }

export { clockLabel }
export type { ImportedGameDetail }
