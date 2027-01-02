import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth, useCan } from '@/features/auth/store'
import { isApiError } from '@/shared/api'
import { useDocumentTitle } from '@/shared/hooks'
import { Button, ConfirmDialog, Icon, Input, Select, Skeleton, StateView } from '@/shared/ui'
import { BankPanel } from './BankPanel'
import { GuessArt } from './GuessArt'
import { guessApi, type GuessState, type Mode, type Round, type Turn } from './api'
import { issueText } from './management'
import './guess.css'

type Command =
  | { kind: 'start'; bankId: string }
  | { kind: 'reveal'; id: string }
  | { kind: Turn['kind']; id: string; text: string }

const maxTurns = 100

function useText() {
  const en = useTranslation().i18n.language.startsWith('en')
  return (zh: string, english: string) => en ? english : zh
}

function useModeTitle() {
  const t = useText()
  return (mode: Mode) => mode === 'block' ? t('猜方块', 'Guess the block') : t('猜化学式', 'Guess the formula')
}

export default function GuessPage() {
  const [params, setParams] = useSearchParams()
  const user = useAuth(state => state.user?.id)
  const canManage = useCan('guess.bank.manage')
  const manage = canManage && params.get('manage') === '1'
  const mode: Mode = params.get('mode') === 'formula' ? 'formula' : 'block'
  const t = useText()
  useDocumentTitle(manage ? t('题库管理', 'Manage banks') : t('猜谜实验室', 'Guess Lab'))

  function navigate(next: Mode, edit = false) {
    const search = new URLSearchParams(params)
    search.set('mode', next)
    if (edit) search.set('manage', '1')
    else search.delete('manage')
    setParams(search, { replace: true })
  }
  if (manage) return <BankPanel mode={mode} onClose={() => navigate(mode)} />
  return <Player key={user} user={user} mode={mode} onMode={navigate}
    onManage={canManage ? () => navigate(mode, true) : undefined} />
}

function Player({ mode, user, onMode, onManage }: {
  mode: Mode; user?: string; onMode: (mode: Mode) => void; onManage?: () => void
}) {
  const t = useText()
  const title = useModeTitle()
  const qc = useQueryClient()
  const key = ['guess', 'state', user, mode]
  const state = useQuery({
    queryKey: key, queryFn: ({ signal }) => guessApi.state(mode, signal),
    enabled: !!user, retry: false, refetchOnWindowFocus: false,
  })
  const [browsing, setBrowsing] = useState(false)
  const [chosen, setChosen] = useState('')
  const [confirm, setConfirm] = useState<'reveal' | 'replace' | null>(null)
  const round = state.data?.round
  const active = round?.status === 'playing'
  const setup = browsing || !round
  const banks = state.data?.banks ?? []
  const selected = banks.find(b => b.id === (chosen || round?.bankId)) ?? banks[0]
  const resume = active && round.bankId === selected?.id
  const action = useMutation({
    mutationFn: (cmd: Command) => {
      switch (cmd.kind) {
        case 'start': return guessApi.start(mode, cmd.bankId)
        case 'reveal': return guessApi.giveUp(cmd.id)
        case 'ask': return guessApi.ask(cmd.id, cmd.text)
        case 'guess': return guessApi.guess(cmd.id, cmd.text)
      }
    },
    retry: false,
    onMutate: () => qc.cancelQueries({ queryKey: key }),
    onSuccess(next) {
      qc.setQueryData<GuessState>(key, old => old && { ...old, round: next })
      setChosen('')
      setBrowsing(false)
    },
    onError(error) {
      if (isApiError(error) && [404, 409, 503].includes(error.status)) void qc.invalidateQueries({ queryKey: key })
    },
    onSettled: () => setConfirm(null),
  })
  const pending = action.isPending ? action.variables : null
  const error = action.isError && <p role="alert" className="form-error">{issueText(action.error)}</p>
  function choose(next: Mode) {
    if (next === mode || pending) return
    setBrowsing(true)
    setChosen('')
    action.reset()
    onMode(next)
  }
  function start() {
    if (!selected || pending) return
    if (resume) setBrowsing(false)
    else if (active) setConfirm('replace')
    else action.mutate({ kind: 'start', bankId: selected.id })
  }

  return <div className="page guess-page" data-mode={mode}>
    <header className="guess-heading">
      <div>
        <h1 className="page__title">{t('猜谜实验室', 'Guess Lab')}</h1>
        {setup && <p>{t('选一个主题，用只能回答「是」或「否」的问题找出谜底。', 'Pick a theme and narrow down the answer with yes or no questions.')}</p>}
      </div>
      {setup ? onManage && <Button icon="layers" size="sm" onClick={onManage} disabled={!!pending}>{t('管理题库', 'Manage banks')}</Button>
        : <Button icon="arrowLeft" size="sm" variant="ghost" disabled={!!pending}
          onClick={() => { setBrowsing(true); action.reset() }}>{t('选择主题', 'Choose theme')}</Button>}
    </header>
    {setup && <div className="guess-modes" role="group" aria-label={t('游戏主题', 'Theme')}>
      {(['block', 'formula'] as const).map(item => <button type="button" key={item} className="guess-mode" data-mode={item}
        aria-pressed={mode === item} aria-label={title(item)} disabled={!!pending} onClick={() => choose(item)}>
        <span className="guess-mode__copy">
          <span className="guess-mode__select" aria-hidden>{mode === item && <Icon name="check" size={15} />}</span>
          <strong>{title(item)}</strong>
          <span>{item === 'block'
            ? t('从用途、产地和材质推理 Minecraft 方块。', 'Find a Minecraft block by its material, uses and origin.')
            : t('从元素组成、状态和性质推理化学式。', 'Identify a formula by its elements, state and properties.')}</span>
        </span>
        <GuessArt mode={item} />
      </button>)}
    </div>}
    {state.isPending ? <div className="guess-loading"><Skeleton h={32} w="36%" /><Skeleton h={44} /></div>
      : state.isError ? <StateView icon="alert" title={issueText(state.error)} action={<Button loading={state.isFetching} onClick={() => void state.refetch()}>{t('重试', 'Retry')}</Button>} />
      : setup ? <section className="guess-setup">
        <div className="guess-setup__controls">
          <label htmlFor="guess-bank">{t('本局题库', 'Question bank')}</label>
          <Select id="guess-bank" value={selected?.id || ''} disabled={!!pending || !banks.length}
            onChange={event => { setChosen(event.target.value); action.reset() }}>
            {banks.map(b => <option key={b.id} value={b.id}>{b.name} · {b.count} {t('题', 'answers')}{b.builtin ? '' : t(' · 自定义', ' · Custom')}</option>)}
          </Select>
          <Button variant="primary" size="lg" iconRight="arrowRight" loading={!!pending} onClick={start} disabled={!selected?.count}>
            {resume ? t('继续游戏', 'Continue') : t('开始游戏', 'Start game')}
          </Button>
        </div>
        {!banks.length && <p role="status">{t('暂时没有可用题库。', 'No banks are available.')}</p>}
        {active && !resume && <p><Button size="sm" disabled={!!pending} onClick={() => { setChosen(''); setBrowsing(false) }}>{t('继续上一局', 'Resume game')}</Button> {round.bankName}</p>}
        {error}
        <ModelStatus ready={state.data.ready} fetching={state.isFetching} busy={!!pending} onRefresh={() => void state.refetch()} />
      </section>
      : <div className="guess-game">
        <section className="guess-clue">
          <div className="guess-clue__art"><GuessArt mode={mode} /></div>
          <div className="guess-clue__body">
            <span className="guess-bank-name"><Icon name="layers" size={15} />{round.bankName}</span>
            <h2>{title(mode)}</h2>
            <div className="guess-score">
              <span>{t('已提问', 'Questions')} <b>{round.turns.filter(turn => turn.kind === 'ask').length}</b></span>
              <span>{t('已猜测', 'Guesses')} <b>{round.turns.filter(turn => turn.kind === 'guess').length}</b></span>
            </div>
            {active && <Button variant="ghost" icon="eye" size="sm" disabled={!!pending} onClick={() => setConfirm('reveal')}>{t('揭晓答案', 'Reveal answer')}</Button>}
          </div>
        </section>
        <section className="guess-play" aria-label={title(mode)}>
          <Log round={round} pending={pending} ready={state.data.ready} />
          {error}
          {active ? <Composer key={round.id} mode={mode} ready={state.data.ready} pending={!!pending} fetching={state.isFetching}
            refresh={() => void state.refetch()} onChange={() => { if (action.isError) action.reset() }}
            submit={(kind, text, clear) => action.mutate({ kind, id: round.id, text }, { onSuccess: clear })} />
            : <div className="guess-final" role="status" data-won={round.status === 'won'}>
              <div>
                <span>{round.status === 'won' ? t('猜对了', 'Correct') : round.turns.length >= maxTurns ? t('次数用完了，答案是', 'Turn limit reached. The answer was') : t('本局答案', 'Answer')}</span>
                <strong>{round.answer}</strong>
              </div>
              <Button variant="primary" icon="refresh" loading={!!pending} onClick={() => {
                if (selected?.id === round.bankId) start()
                else setBrowsing(true)
              }}>{selected?.id === round.bankId ? t('再来一局', 'Play again') : t('更换题库', 'Choose bank')}</Button>
            </div>}
        </section>
      </div>}
    <ConfirmDialog open={!!confirm} loading={!!pending} onClose={() => { if (!pending) setConfirm(null) }}
      title={confirm === 'reveal' ? t('揭晓答案？', 'Reveal the answer?') : t('开始新的一局？', 'Start a new game?')}
      body={confirm === 'reveal' ? t('揭晓后本局结束，你仍可回看所有线索。', 'This ends the game. You can still review your clues.')
        : t('新题会替换这个主题下尚未完成的游戏。', 'This will replace the unfinished game for this theme.')}
      confirmLabel={confirm === 'reveal' ? t('揭晓答案', 'Reveal answer') : t('开始新局', 'New game')}
      onConfirm={() => {
        if (pending || !round) return
        if (confirm === 'reveal') action.mutate({ kind: 'reveal', id: round.id })
        else if (selected) action.mutate({ kind: 'start', bankId: selected.id })
      }} />
  </div>
}

function ModelStatus({ ready, fetching, busy, onRefresh }: { ready: boolean; fetching: boolean; busy: boolean; onRefresh: () => void }) {
  const t = useText()
  return <div className="guess-network" role="status">
    <Icon name={ready ? 'globe' : 'info'} size={16} />
    <span>{ready ? t('AI 联网核实每个问题。请写完整问题，之前的问答不会发送给模型。', 'AI checks each question online. Ask a complete question, as earlier turns are not sent to the model.')
      : t('联网提问尚未开启，可以直接猜答案。', 'Web questions are unavailable. You can still guess the answer.')}</span>
    {!ready && <button type="button" onClick={onRefresh} disabled={fetching || busy}>{fetching ? t('刷新中…', 'Checking…') : t('刷新状态', 'Check again')}</button>}
  </div>
}

function Log({ round, pending, ready }: { round: Round; pending: Command | null; ready: boolean }) {
  const t = useText()
  const feed = useRef<HTMLOListElement>(null)
  const sending = pending && 'text' in pending ? pending : null
  useEffect(() => {
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight
  }, [round.id, round.turns.length, sending])
  return <>
    <header className="guess-log-head">
      <h2>{t('本局记录', 'Game log')}</h2>
      <span title={t('提问和猜测共 100 次', 'Up to 100 questions and guesses combined')}>{round.turns.length} / {maxTurns}</span>
    </header>
    {round.turns.length || sending ? <ol ref={feed} className="guess-log" aria-live="polite" aria-relevant="additions text">
      {round.turns.map((turn, index) => <li key={index}>
        <small>{String(index + 1).padStart(2, '0')}</small>
        <span>{turn.kind === 'guess' && <b>{t('猜', 'Guess')}</b>}{turn.text}</span>
        <strong data-yes={turn.yes}>
          <Icon name={turn.yes ? 'check' : 'close'} size={15} />
          {turn.kind === 'ask' ? turn.yes ? t('是', 'Yes') : t('否', 'No') : turn.yes ? t('猜对了', 'Correct') : t('猜错了', 'Incorrect')}
        </strong>
      </li>)}
      {sending && <li className="guess-log__pending">
        <small>{String(round.turns.length + 1).padStart(2, '0')}</small>
        <span>{sending.text}</span>
        <strong>{sending.kind === 'ask' ? t('联网核实中…', 'Searching…') : t('核对中…', 'Checking…')}</strong>
      </li>}
    </ol> : <div className="guess-empty">
      <Icon name={ready ? 'chat' : 'eyeOff'} size={26} />
      <strong>{round.status !== 'playing' ? t('没有提问或猜测', 'No turns taken') : ready ? t('从一个特征问起', 'Start with a property') : t('猜猜抽到了什么', 'What did you get?')}</strong>
      {round.status === 'playing' && <p>{ready ? t('根据「是」或「否」缩小范围，有把握时直接猜。', 'Use yes or no answers to narrow it down, then make a guess.')
        : t('猜错了可以再试，也可以随时揭晓谜底。', 'Try again after a miss or reveal the answer at any time.')}</p>}
    </div>}
  </>
}

function Composer({ mode, ready, pending, fetching, refresh, onChange, submit }: {
  mode: Mode; ready: boolean; pending: boolean; fetching: boolean; refresh: () => void; onChange: () => void
  submit: (kind: Turn['kind'], text: string, clear: () => void) => void
}) {
  const t = useText()
  const input = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState({ ask: '', guess: '' })
  const [tab, setTab] = useState<Turn['kind']>(ready ? 'ask' : 'guess')
  const kind = ready ? tab : 'guess'
  const asking = kind === 'ask'
  const limit = asking ? 200 : 80
  const examples = mode === 'block'
    ? [t('它会发光吗？', 'Does it emit light?'), t('它会自然生成吗？', 'Does it generate naturally?'), t('它能储存物品吗？', 'Can it store items?')]
    : [t('它含氧吗？', 'Does it contain oxygen?'), t('它是单质吗？', 'Is it an element?'), t('常温常压下它是气体吗？', 'Is it a gas at room temperature and normal pressure?')]
  const placeholder = asking ? t('输入能用「是」或「否」回答的问题', 'Enter a yes or no question')
    : mode === 'block' ? t('输入方块名称', 'Enter a block name') : t('输入化学式，例如 H2O', 'Enter a formula, e.g. H2O')
  function change(text: string) {
    onChange()
    setDraft(old => ({ ...old, [kind]: text }))
  }
  return <form className="guess-composer" onSubmit={event => {
    event.preventDefault()
    const text = draft[kind].trim()
    if (pending || !text || text.length > limit) return
    submit(kind, text, () => {
      setDraft(old => ({ ...old, [kind]: '' }))
      input.current?.focus({ preventScroll: true })
    })
  }}>
    <div className="guess-composer__head">
      <div className="guess-switch" role="group" aria-label={t('作答方式', 'Action')}>
        {(['ask', 'guess'] as const).map(item => <button type="button" key={item} aria-pressed={item === kind}
          disabled={pending || (!ready && item === 'ask')}
          onClick={() => { setTab(item); onChange(); input.current?.focus() }}>
          <Icon name={item === 'ask' ? 'globe' : 'checkCircle'} size={16} />
          {item === 'ask' ? t('联网提问', 'Ask online') : t('猜答案', 'Guess')}
        </button>)}
      </div>
      <small>{draft[kind].length} / {limit}</small>
    </div>
    {asking ? <div className="guess-examples">
      {examples.map(example => <button type="button" key={example} disabled={pending} onClick={() => { change(example); input.current?.focus() }}>{example}</button>)}
    </div> : <p>{mode === 'block' ? t('可填写方块中文名或英文 ID。', 'Enter a block name or English ID.')
      : t('元素符号区分大小写，数字可用 2 或 ₂。', 'Element symbols are case-sensitive. Both 2 and ₂ work.')}</p>}
    <div className="guess-entry">
      <Input ref={input} value={draft[kind]} readOnly={pending} aria-label={placeholder} placeholder={placeholder}
        maxLength={limit} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} onChange={e => change(e.target.value)} />
      <Button type="submit" variant="primary" loading={pending} disabled={!draft[kind].trim()}>{asking ? t('提问', 'Ask') : t('提交', 'Submit')}</Button>
    </div>
    {(asking || !ready) && <ModelStatus ready={ready} fetching={fetching} busy={pending} onRefresh={refresh} />}
  </form>
}
