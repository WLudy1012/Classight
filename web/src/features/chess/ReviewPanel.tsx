import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { isApiError } from '@/shared/api'
import { errorMessage } from '@/shared/i18n'
import { Button } from '@/shared/ui'
import { chess } from './api'
import type { Words } from './words'

export function ReviewPanel({ me, w }: { me?: string; w: Words }) {
  const [choice, select] = useState('')
  const [requested, run] = useState('')
  const list = useQuery({ queryKey: ['chess', 'reviews', me], queryFn: ({ signal }) => chess.reviews(signal), retry: false })
  const review = useQuery({ queryKey: ['chess', 'review', me, requested], queryFn: ({ signal }) => chess.review(requested, signal),
    enabled: !!requested, retry: false, staleTime: Infinity, refetchOnWindowFocus: false })
  const selected = choice || list.data?.games[0]?.id || ''
  const data = requested === selected ? review.data : undefined
  const error = list.error ?? (requested === selected ? review.error : null)
  return <section className="chess-review">
    <h2>{w.review}</h2>
    {list.isPending && <p role="status">{w.loading}</p>}
    {list.data && <>
      {!list.data.engineAvailable && <p role="status">{w.noEngine}</p>}
      {list.data.games.length ? <div className="chess-review-controls">
        <label>{w.reviewGame}<select value={selected} onChange={e => { select(e.target.value); run('') }}>
          {list.data.games.map(g => <option key={g.id} value={g.id}>{g.whiteName} {w.versus} {g.blackName} · {new Date(g.updated).toLocaleString(w.language)}</option>)}
        </select></label>
        <Button disabled={!list.data.engineAvailable || review.isFetching} loading={review.isFetching} onClick={() => {
          if (requested === selected) void review.refetch()
          else run(selected)
        }}>{w.analyze}</Button>
      </div> : <p>{w.emptyReview}</p>}
    </>}
    {error && <p role="alert">{isApiError(error) ? error.message : errorMessage(error)} <Button size="sm" onClick={() => void (list.error ? list : review).refetch()}>{w.retry}</Button></p>}
    {data && <div aria-live="polite"><p>{data.engine} · {w.depth} {data.depth}</p>
      <div className="chess-review-sides">{(['white', 'black'] as const).map(side => {
        const s = data[side]
        return <div key={side}><h3>{w[side]}</h3><dl>
          <div><dt>{w.samples}</dt><dd>{s.samples.length}</dd></div>
          <div><dt>{w.match}</dt><dd>{s.topRate == null ? '—' : Math.round(s.topRate * 100) + '%'}</dd></div>
          <div><dt>{w.loss}</dt><dd>{s.meanLoss ?? '—'}</dd></div>
          <div><dt>{w.streak}</dt><dd>{s.pattern?.longestRun ?? w.short}</dd></div>
        </dl>
        {!!s.samples.length && <details><summary>{w.details}</summary><table>
          <thead><tr><th>{w.ply}</th><th>{w.played}</th><th>{w.firstChoice}</th><th>{w.cpLoss}</th></tr></thead>
          <tbody>{s.samples.map(p => <tr key={p.ply}><td>{p.ply}</td><td>{p.played}</td><td>{p.firstChoice}</td><td>{p.loss}</td></tr>)}</tbody>
        </table></details>}</div>
      })}</div>
      {data.antiCheat && <section className="chess-anticheat" data-level={data.antiCheat.level} aria-label={w.antiCheat}>
        <h3>{w.antiCheat} <span className="chess-level" data-level={data.antiCheat.level}>{w.suspectLevel[data.antiCheat.level]} · {data.antiCheat.score}/100</span></h3>
        <p className="muted small">{w.antiCheatHelp}</p>
        {!data.antiCheat.moveTimesAvailable && <p className="muted small">{w.noMoveTimes}</p>}
        <div className="chess-review-sides">{(['white', 'black'] as const).map(side => {
          const a = data.antiCheat[side]
          return <div key={side}><h4>{w[side]} <span className="chess-level" data-level={a.level}>{w.suspectLevel[a.level]} · {a.score}/100</span></h4>
            <dl>
              <div><dt>{w.suspicion}</dt><dd>{a.score}</dd></div>
              <div><dt>{w.timing}</dt><dd>{a.averageMoveMs == null ? '—' : w.averageMs.replace('{{n}}', String(Math.round(a.averageMoveMs)))}</dd></div>
              <div><dt>{w.fastRatio}</dt><dd>{a.fastMoveRatio == null ? '—' : Math.round(a.fastMoveRatio * 100) + '%'}</dd></div>
            </dl>
            {a.factors.length ? <ul className="chess-factors">{a.factors.map(f => <li key={f}>{w.factors[f] ?? f}</li>)}</ul> : <p className="muted small">{w.noFactors}</p>}
          </div>
        })}</div>
      </section>}
    </div>}
  </section>
}
