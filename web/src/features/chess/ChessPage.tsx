import { useCallback, useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { useAuth, useCan } from '@/features/auth/store'
import { isApiError } from '@/shared/api'
import { useDocumentTitle } from '@/shared/hooks'
import { errorMessage } from '@/shared/i18n'
import { Button, ConfirmDialog, Select } from '@/shared/ui'
import { chess, type Game, type Rating, type Room } from './api'
import { Board } from './Board'
import { AppearanceButton } from './AppearanceButton'
import { ImportPanel } from './ImportPanel'
import { ReviewPanel } from './ReviewPanel'
import { AnalysisPanel } from './AnalysisPanel'
import { MoveTimeline, Transport } from './MoveTimeline'
import { replay } from './rules'
import { useWords, type Words } from './words'
import './chess.css'
import './analysis.css'

function message(error: unknown) {
  return isApiError(error) && (error.status === 409 || error.code.startsWith('chess.engine_')) ? error.message : errorMessage(error)
}
function status(room: Room, w: Words) { return room.winner ? `${w[room.winner]} ${w.wins} · ${w[room.status]}` : w[room.status] }
const ongoing = (room: Room) => room.status === 'waiting' || room.status === 'playing'

const TIME_CONTROLS = [
  { id: '3+2', initialSeconds: 180, incrementSeconds: 2 },
  { id: '5+0', initialSeconds: 300, incrementSeconds: 0 },
  { id: '5+3', initialSeconds: 300, incrementSeconds: 3 },
  { id: '10+0', initialSeconds: 600, incrementSeconds: 0 },
  { id: '15+10', initialSeconds: 900, incrementSeconds: 10 },
] as const

export function timeControlLabel(seconds: number, increment: number, w: Words) {
  if (!seconds) return w.noClock
  // Compact lichess-style notation: 5+3, 10+0, or m:ss for odd values.
  const base = seconds % 60 === 0 ? String(seconds / 60) : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  return `${base}+${increment}`
}

function formatClock(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

type HubView = 'lobby' | 'analysis' | 'import' | 'review'

export default function ChessPage() {
  const userId = useAuth(s => s.user?.id)
  const canReview = useCan('chess.review')
  const [search, setSearch] = useSearchParams()
  const w = useWords()
  const watching = search.get('watch')
  const id = watching || search.get('game')
  const source = search.get('source')
  useDocumentTitle(w.title)
  const requested = search.get('view')
  const view: HubView = requested === 'analysis' ? 'analysis' : requested === 'import' ? 'import' : requested === 'review' && canReview ? 'review' : 'lobby'

  function go(next: { id?: string; spectator?: boolean; view?: HubView; source?: string }) {
    const params = new URLSearchParams(search)
    params.delete('game')
    params.delete('view')
    params.delete('watch')
    params.delete('source')
    if (next.id) params.set(next.spectator ? 'watch' : 'game', next.id)
    if (next.source) params.set('source', next.source)
    if (next.view && next.view !== 'lobby') params.set('view', next.view)
    setSearch(params)
  }

  if (id) return <div className="chess-page chess-page--match"><Match key={`${userId}/${id}/${!!watching}`} id={id} spectator={!!watching}
    analyze={() => go({ view: 'analysis', source: `${watching ? 'watch' : 'game'}:${id}` })} me={userId} back={() => go({})} w={w} /></div>

  const tabs: { id: HubView; label: string }[] = [
    { id: 'lobby', label: w.tabs.lobby },
    { id: 'analysis', label: w.tabs.analysis },
    { id: 'import', label: w.tabs.import },
    ...(canReview ? [{ id: 'review' as const, label: w.tabs.review }] : []),
  ]
  return <div className="page chess-page chess-page--hub">
    <header className="chess-top">
      <div className="chess-top__title">
        <h1 className="page__title">{w.title}</h1>
        <p className="muted">{view === 'lobby' ? w.lobbySubtitle : view === 'analysis' ? w.analysisHelp : view === 'import' ? w.importHelp : w.reviewHelp}</p>
      </div>
      <div className="chess-toolbar">
        <nav className="chess-tabs" aria-label={w.tabs.label}>
          {tabs.map(tab => <button key={tab.id} type="button" aria-current={view === tab.id ? 'page' : undefined} onClick={() => go({ view: tab.id })}>{tab.label}</button>)}
        </nav>
        <AppearanceButton w={w} />
      </div>
    </header>
    {view === 'analysis' ? <AnalysisPanel key={source} initialSource={source} me={userId} w={w} />
      : view === 'import' ? <ImportPanel me={userId} w={w} onAnalyze={id => go({ view: 'analysis', source: `import:${id}` })} />
      : view === 'review' ? <div className="chess-review-page"><ReviewPanel me={userId} w={w} /></div>
        : <Lobby me={userId} onOpen={(gameId, spectator) => go({ id: gameId, spectator })} w={w} />}
    <a className="chess-notices" href="/api/v1/plugins/chess/ui/notices.txt" target="_blank" rel="noreferrer">{w.notices}</a>
  </div>
}

function Lobby({ me, onOpen, w }: { me?: string; onOpen: (id: string, spectator?: boolean) => void; w: Words }) {
  const cache = useQueryClient()
  const [preset, setPreset] = useState<string>('10+0')
  const [rated, setRated] = useState(true)
  const [preference, setPreference] = useState(2)
  const [mySide, setMySide] = useState<'white' | 'black'>('white')
  const query = useQuery({ queryKey: ['chess', 'lobby', me], queryFn: ({ signal }) => chess.lobby(signal), refetchInterval: 4000, retry: false })
  const bots = useQuery({
    queryKey: ['chess', 'engines', me], queryFn: ({ signal }) => chess.botOptions(signal),
    enabled: !!me && !!query.data && !query.data.activeId, staleTime: 60_000, retry: false,
  })
  const levels = bots.data?.levels ?? []
  const choice = levels.find(item => item.available && item.level === preference) ?? levels.find(item => item.available)
  const board = useQuery({ queryKey: ['chess', 'leaderboard', me], queryFn: ({ signal }) => chess.leaderboard(signal), refetchInterval: 15000, retry: false, enabled: !!me })
  const action = useMutation({
    mutationFn: (target: { id?: string; initialSeconds?: number; incrementSeconds?: number; rated?: boolean }) =>
      target.id ? chess.join(target.id) : chess.create({ initialSeconds: target.initialSeconds, incrementSeconds: target.incrementSeconds, rated: target.rated }),
    onSuccess: async g => { void cache.invalidateQueries({ queryKey: ['chess', 'lobby', me] }); onOpen(g.room.id) },
    onError: () => { void query.refetch() },
  })
  const botAction = useMutation({
    mutationFn: (level: number) => chess.createBot(level, mySide === 'white' ? 'black' : 'white'),
    onSuccess: async g => { void cache.invalidateQueries({ queryKey: ['chess', 'lobby', me] }); onOpen(g.room.id) },
    onError: () => { void query.refetch() },
  })
  const lobby = query.isError && isApiError(query.error) && [401, 403, 404].includes(query.error.status) ? undefined : query.data
  const selected = TIME_CONTROLS.find(tc => tc.id === preset) ?? TIME_CONTROLS[3]
  const create = () => action.mutate({ initialSeconds: selected.initialSeconds, incrementSeconds: selected.incrementSeconds, rated })
  return <>
    {action.isError && <p role="alert" className="field__error">{message(action.error)}</p>}
    {botAction.isError && <p role="alert" className="field__error">{message(botAction.error)}</p>}
    {query.isPending && <p role="status" className="muted">{w.loading}</p>}
    {query.isError && <p role="alert">{message(query.error)} <Button size="sm" onClick={() => void query.refetch()}>{w.retry}</Button></p>}
    {lobby && <div className="chess-hub">
      <div className="chess-hub__main">
        <section className="chess-panel chess-quick" aria-label={w.quickPair}>
          <div className="chess-panel__head">
            <h2>{w.quickPair}</h2>
            {!lobby.activeId && <label className="chess-rated"><input type="checkbox" checked={rated} onChange={e => setRated(e.target.checked)} /> {w.rated}</label>}
          </div>
          {lobby.activeId ? <div className="chess-quick__active">
            <p className="muted">{w.activeGameHint}</p>
            <Button variant="primary" onClick={() => onOpen(lobby.activeId!)}>{w.resume}</Button>
          </div> : <>
            <div className="chess-quick__row">
              <div className="chess-times" role="group" aria-label={w.timeControl}>
                {TIME_CONTROLS.map(tc => <button key={tc.id} type="button" aria-pressed={preset === tc.id} onClick={() => setPreset(tc.id)}>{tc.id}</button>)}
              </div>
              <Button variant="primary" loading={action.isPending} onClick={create}>{w.create}</Button>
            </div>
            <p className="muted small">{w.timeControlHint}</p>
            <div className="chess-vs-ai">
              <div className="chess-vs-ai__head"><h3>{w.aiTitle}</h3><span className="muted small">{w.aiHint}</span></div>
              <div className="chess-vs-ai__row">
                <label className="chess-vs-ai__field">{w.aiLevel}
                  <Select value={choice?.level ?? ''} disabled={!choice || botAction.isPending} onChange={e => setPreference(Number(e.target.value))} aria-label={w.aiLevel}>
                    {!choice && <option value="">—</option>}
                    {levels.map(item => <option key={item.level} value={item.level} disabled={!item.available}>{w.aiLevelName.replace('{{n}}', String(item.level))}</option>)}
                  </Select>
                </label>
                <div className="chess-times" role="group" aria-label={w.aiSide}>
                  <button type="button" aria-pressed={mySide === 'white'} onClick={() => setMySide('white')}>{w.aiWhite}</button>
                  <button type="button" aria-pressed={mySide === 'black'} onClick={() => setMySide('black')}>{w.aiBlack}</button>
                </div>
                <Button variant="secondary" loading={botAction.isPending} disabled={!choice || action.isPending} onClick={() => choice && botAction.mutate(choice.level)}>{w.aiStart}</Button>
              </div>
              {choice && <p className="muted small num">{choice.engine ?? bots.data?.engine} · Skill {choice.skill} · {w.depth} {choice.depth} · {choice.moveTimeMs} ms</p>}
              {bots.isError ? <p role="alert">{message(bots.error)} <Button size="sm" onClick={() => void bots.refetch()}>{w.retry}</Button></p>
                : bots.data && (!choice || levels.some(item => !item.available)) && <p className="muted small">{choice ? w.aiPartial : w.aiUnavailable}</p>}
            </div>
          </>}
        </section>

        <section className="chess-panel">
          <div className="chess-panel__head"><h2>{w.openChallenges}</h2>{!!lobby.open.length && <span className="chess-count">{lobby.open.length}</span>}</div>
          {lobby.open.length ? <ul className="chess-rows">{lobby.open.map(room => <li key={room.id}>
            <span className="chess-rows__main">
              <span className="chess-rows__who"><i className="chess-color" data-white /><strong>{room.whiteName}</strong><small className="num">{room.whiteRating}</small></span>
              <span className="chess-chips"><span className="chess-chip">{timeControlLabel(room.initialSeconds, room.incrementSeconds, w)}</span><span className="chess-chip">{room.rated ? w.rated : w.casual}</span></span>
            </span>
            <Button size="sm" variant="secondary" disabled={!!lobby.activeId || action.isPending} onClick={() => action.mutate({ id: room.id })}>{w.joinAsBlack}</Button>
          </li>)}</ul> : <p className="muted chess-empty">{w.emptyOpen}</p>}
        </section>

        <section className="chess-panel">
          <div className="chess-panel__head"><h2>{w.liveGames}</h2><span className="chess-count">{lobby.live?.length ?? 0}</span></div>
          {lobby.live?.length ? <ul className="chess-rows">{lobby.live.map(room => <li key={room.id}>
            <span className="chess-rows__main">
              <span className="chess-rows__who"><i className="chess-color" data-white /><strong>{room.whiteName}</strong><small>{room.whiteRating}</small>
                <span className="muted">{w.versus}</span><i className="chess-color" /><strong>{room.blackName}</strong><small>{room.blackRating}</small></span>
              <span className="chess-chips"><span className="chess-live">{w.live}</span><span className="chess-chip">{timeControlLabel(room.initialSeconds, room.incrementSeconds, w)}</span>
                <span className="chess-chip">{room.rated ? w.rated : w.casual}</span></span>
            </span>
            <Button size="sm" variant="secondary" onClick={() => onOpen(room.id, true)}>{w.spectate}</Button>
          </li>)}</ul> : <p className="muted chess-empty">{w.noLive}</p>}
        </section>

        <section className="chess-panel">
          <div className="chess-panel__head"><h2>{w.mine}</h2>{!!lobby.mine.length && <span className="chess-count">{lobby.mine.length}</span>}</div>
          {lobby.mine.length ? <ul className="chess-rows">{lobby.mine.map(room => <li key={room.id}>
            <span className="chess-rows__main">
              <strong>{room.whiteName}{room.blackName && ` ${w.versus} ${room.blackName}`}</strong>
              <span className="chess-chips"><span className="chess-chip">{status(room, w)}</span>{room.botSide ? <span className="chess-chip">{w.aiChip.replace('{{n}}', String(room.botLevel))}</span> : <><span className="chess-chip">{timeControlLabel(room.initialSeconds, room.incrementSeconds, w)}</span><span className="chess-chip">{room.rated ? w.rated : w.casual}</span></>}</span>
            </span>
            <Button size="sm" variant="ghost" onClick={() => onOpen(room.id)}>{ongoing(room) ? w.resume : w.openGame}</Button>
          </li>)}</ul> : <p className="muted chess-empty">{w.emptyMine}</p>}
        </section>
      </div>

      <aside className="chess-hub__side">
        <section className="chess-panel chess-rating-card">
          <div className="chess-panel__head"><h2>{w.myRating}</h2>{lobby.me.games > 0 && lobby.me.rank ? <span className="chess-rank">#{lobby.me.rank}</span> : null}</div>
          <RatingSummary rating={lobby.me} w={w} />
        </section>
        <section className="chess-panel chess-leaderboard-card">
          <div className="chess-panel__head"><h2>{w.leaderboard}</h2></div>
          {board.data?.length ? <ol className="chess-leaderboard">{board.data.slice(0, 10).map(entry => <li key={entry.userId} aria-current={entry.userId === me}>
            <span className="chess-leaderboard__rank num">{entry.rank}</span><strong>{entry.name}</strong><span className="chess-leaderboard__rating num">{entry.rating}</span><small>{entry.wins}/{entry.draws}/{entry.losses}</small>
          </li>)}</ol> : <p className="muted small">{w.emptyLeaderboard}</p>}
        </section>
      </aside>
    </div>}
  </>
}

function RatingSummary({ rating, w }: { rating: Rating; w: Words }) {
  return <div className="chess-rating-summary">
    <div className="chess-rating-value">{rating.games < 1 ? w.unratedPlayer : rating.rating}</div>
    {rating.games > 0 ? <dl className="chess-stats">
      <div><dt>{w.record}</dt><dd className="num">{rating.wins} / {rating.draws} / {rating.losses}</dd></div>
      <div><dt>{w.gamesPlayed}</dt><dd className="num">{rating.games}</dd></div>
      <div><dt>{w.peak}</dt><dd className="num">{rating.peak}</dd></div>
      <div><dt>RD</dt><dd className="num">±{Math.round(rating.deviation)}</dd></div>
    </dl> : <p className="muted small">{w.ratingStartHint}</p>}
  </div>
}

function useGame(id: string, spectator: boolean) {
  const [game, setGame] = useState<Game>()
  const [error, setError] = useState<unknown>()
  const [retry, setRetry] = useState(0)
  const update = useCallback((next: Game) => setGame(old => {
    if (!old || next.revision > old.revision) return next
    if (next.revision < old.revision || next.serverNow <= old.serverNow) return old
    return { ...old, serverNow: next.serverNow }
  }), [])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let after: number | undefined
    let timer: ReturnType<typeof setTimeout>
    async function watch() {
      try {
        const latest = await (spectator ? chess.spectate : chess.watch)(id, after, signal)
        if (signal.aborted) return
        update(latest)
        setError(undefined)
        after = latest.revision
        if (ongoing(latest.room)) timer = setTimeout(watch, 0)
      } catch (e) {
        if (signal.aborted) return
        setError(e)
        if (isApiError(e) && [401, 403, 404].includes(e.status)) { setGame(undefined); return }
        after = undefined
        timer = setTimeout(watch, 2000)
      }
    }
    void watch()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [id, retry, update, spectator])
  return { game, update, error, refresh: () => setRetry(n => n + 1) }
}

function PlayerBar({ side, name, rating, clock, active, low, you, bot, timed, ariaLabel, w }: {
  side: 'white' | 'black'; name: string | null; rating: number; clock: number; active: boolean; low: boolean; you: boolean; bot: boolean; timed: boolean; ariaLabel: string; w: Words
}) {
  return <div className="chess-player" data-active={active} data-low={low} data-timed={timed}>
    <i className="chess-color" data-white={side === 'white' || undefined} />
    <span className="chess-player__name">
      <strong>{name ?? w.waiting}</strong>
      {name && !bot && <small className="num">{rating}</small>}
      {you && <small>({w.you})</small>}
    </span>
    <span className="chess-clock num" aria-label={ariaLabel}>{!name ? '—' : timed ? formatClock(clock) : w.noClock}</span>
  </div>
}

function Match({ id, me, back, w, spectator, analyze }: { id: string; spectator: boolean; analyze: () => void; me?: string; back: () => void; w: Words }) {
  const { game, update, error, refresh } = useGame(id, spectator)
  const [orientation, setOrientation] = useState<'white' | 'black'>('white')
  const [rewind, setRewind] = useState<number | null>(null)
  const [shared, setShared] = useState('')
  async function share() {
    const url = new URL(window.location.href)
    url.searchParams.delete('game')
    url.searchParams.set('watch', id)
    try { await navigator.clipboard.writeText(url.href); setShared(w.analysisCopied) }
    catch { setShared(w.copyFailed) }
    window.setTimeout(() => setShared(''), 2000)
  }
  const [confirm, setConfirm] = useState<number>()
  const [tick, setTick] = useState(() => Date.now())
  const [receivedAt, setReceivedAt] = useState(() => Date.now())
  const action = useMutation({
    mutationFn: (perform: () => Promise<Game>) => perform(),
    onSuccess: updated => { update(updated); setConfirm(undefined) },
    onError: () => { setConfirm(undefined); refresh() },
  })
  const unavailable = spectator && isApiError(error) && error.status === 404
  const room = game?.room
  const side = spectator ? orientation : room?.whiteId === me ? 'white' : 'black'
  const top: 'white' | 'black' = side === 'white' ? 'black' : 'white'
  const turn = game?.fen.split(' ')[1] === 'w' ? 'white' : 'black'
  const mine = !spectator && room?.status === 'playing' && side === turn
  const leaveLabel = room?.status === 'waiting' ? w.cancel : w.resign
  const { sans, fens } = useMemo(() => replay(game?.moves ?? []), [game?.moves])
  const cursor = rewind ?? sans.length
  const pick = (ply: number) => setRewind(ply >= sans.length ? null : ply)
  const displayed = useMemo(() => game && rewind !== null
    ? { ...game, fen: fens[cursor] ?? game.fen, moves: game.moves.slice(0, cursor) }
    : game, [game, rewind, cursor, fens])
  useEffect(() => { setReceivedAt(Date.now()); setTick(Date.now()) }, [game?.serverNow, game?.revision])
  useEffect(() => {
    if (!game || game.room.status !== 'playing' || game.room.initialSeconds <= 0) return
    const timer = setInterval(() => setTick(Date.now()), 250)
    return () => clearInterval(timer)
  }, [game?.room.status, game?.room.initialSeconds, game?.revision])
  const elapsed = game && game.room.status === 'playing' ? Math.max(0, (game.serverNow - game.lastMoveAt) + (tick - receivedAt)) : 0
  const whiteLeft = game ? (turn === 'white' ? game.whiteTimeMs - elapsed : game.whiteTimeMs) : 0
  const blackLeft = game ? (turn === 'black' ? game.blackTimeMs - elapsed : game.blackTimeMs) : 0
  const left = (s: 'white' | 'black') => s === 'white' ? whiteLeft : blackLeft
  return <div className="chess-page__match">
    <header className="chess-match-head">
      <div className="chess-toolbar">
        <Button variant="ghost" size="sm" icon="arrowLeft" onClick={back}>{w.back}</Button>
        {room?.status === 'playing' && !room.botSide && <Button variant="ghost" size="sm" onClick={() => void share()}>{shared || w.shareWatch}</Button>}
        <AppearanceButton w={w} />
      </div>
      <div className="chess-match-head__title"><h1 className="page__title">{spectator ? w.liveGames : w.title}</h1>{room && <span className="chess-chips">
        {room.botSide ? <><span className="chess-chip">{w.aiChip.replace('{{n}}', String(room.botLevel))}</span><span className="chess-chip">{w.aiUnrated}</span></> : <>
          <span className="chess-chip">{timeControlLabel(room.initialSeconds, room.incrementSeconds, w)}</span>
          <span className="chess-chip">{room.rated ? w.rated : w.casual}</span>
        </>}
      </span>}</div>
    </header>
    {!game && !error && <p role="status" className="muted">{w.loading}</p>}
    {!!error && <p role="alert">{game ? w.reconnect : unavailable ? w.watchExpired : message(error)} <Button size="sm" onClick={refresh}>{w.retry}</Button></p>}
    {action.isError && <p role="alert" className="field__error">{message(action.error)}</p>}
    {game && room && <div className="chess-match">
      <div className="chess-play-area">
        <PlayerBar side={top} name={top === 'white' ? room.whiteName : room.blackName} rating={top === 'white' ? room.whiteRating : room.blackRating}
          clock={left(top)} active={turn === top && room.status === 'playing'} low={room.status === 'playing' && room.initialSeconds > 0 && left(top) < 30000}
          you={false} bot={room.botSide === top} timed={room.status !== 'waiting' && room.initialSeconds > 0} ariaLabel={top === 'white' ? w.whiteClock : w.blackClock} w={w} />
        <div className="chess-board-shell">
          <Board game={displayed ?? game} side={side} enabled={mine && !action.isPending && !error}
            onMove={move => action.mutateAsync(() => chess.play(id, game.revision, move))} w={w} />
        </div>
        <PlayerBar side={side} name={side === 'white' ? room.whiteName : room.blackName} rating={side === 'white' ? room.whiteRating : room.blackRating}
          clock={left(side)} active={turn === side && room.status === 'playing'} low={room.status === 'playing' && room.initialSeconds > 0 && left(side) < 30000}
          you={!spectator} bot={room.botSide === side} timed={room.status !== 'waiting' && room.initialSeconds > 0} ariaLabel={side === 'white' ? w.whiteClock : w.blackClock} w={w} />
      </div>
      <aside className="chess-sidebar">
        <div className="chess-info" role="status" aria-live="polite" data-result={!ongoing(room)}>
          <strong>{room.status === 'playing' ? spectator ? rewind === null ? w.watching : w.history : mine ? w.yourTurn : w.opponentTurn : status(room, w)}</strong>
          {room.status === 'playing' && <span>{spectator && <span className="chess-live">{w.live} · </span>}{w[turn]} {w.turn}{game.inCheck && ` · ${w.check}`}</span>}
          {room.status === 'waiting' && <span>{w.waitingHint}</span>}
          {spectator && !ongoing(room) && <span>{w.watchWindow}</span>}
        </div>
        {spectator && <div className="chess-actions">
          <Button size="sm" onClick={() => setOrientation(side === 'white' ? 'black' : 'white')}>{w.analysisFlip}</Button>
          {rewind !== null && <Button size="sm" variant="primary" onClick={() => setRewind(null)}>{ongoing(room) ? w.returnLive : w.lastMove} +{sans.length - cursor}</Button>}
        </div>}
        {!ongoing(room) && !!sans.length && <Button size="sm" variant="secondary" onClick={analyze}>{w.analysisTitle}</Button>}
        {!spectator && ongoing(room) && <div className="chess-actions">
          {mine && game.canClaimDraw && <Button size="sm" disabled={action.isPending || !!error} onClick={() => action.mutate(() => chess.draw(id, game.revision))}>{w.claim}</Button>}
          <Button size="sm" variant="ghost" disabled={action.isPending || !!error} onClick={() => setConfirm(game.revision)}>{leaveLabel}</Button>
        </div>}
        <section className="chess-panel chess-record"><div className="chess-panel__head"><h2>{w.moves}</h2>{!!sans.length && <span className="chess-count">{Math.ceil(sans.length / 2)}</span>}</div>
          {spectator ? <>
            <Transport cursor={cursor} total={sans.length} pick={pick} w={w} />
            <MoveTimeline sans={sans} cursor={cursor} pick={pick} w={w} />
          </> : sans.length === 0 ? <p className="muted chess-empty">{w.noMoves}</p>
            : <ol>{Array.from({ length: Math.ceil(sans.length / 2) }, (_, n) => {
              const i = n * 2
              return <li key={i}><small>{i / 2 + 1}.</small><span>{sans[i]}</span><span>{sans[i + 1] ?? '—'}</span></li>
            })}</ol>}
        </section>
      </aside>
      <ConfirmDialog open={!spectator && confirm === game.revision && ongoing(room)} title={leaveLabel} danger loading={action.isPending}
        body={room.status === 'waiting' ? w.cancelBody : w.resignBody}
        onClose={() => setConfirm(undefined)} onConfirm={() => action.mutate(() => chess.leave(id, game.revision))} />
    </div>}
  </div>
}
