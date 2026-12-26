import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { can, useAuth } from '@/features/auth/store'
import { isApiError } from '@/shared/api'
import { createClientId } from '@/shared/clientId'
import { useDocumentTitle } from '@/shared/hooks'
import { errorMessage, formatDate } from '@/shared/i18n'
import {
  Avatar, Badge, Button, ConfirmDialog, Dialog, Field, Input, Skeleton, StateView, Textarea, toast,
} from '@/shared/ui'
import { chatApi, type Conversation, type ConversationList, type Message, type Person } from './api'
import './chat.css'

const atEnd = (el: HTMLElement) => el.scrollHeight - el.scrollTop - el.clientHeight < 60
const day = (message: Message) => new Date(message.sentAt).toDateString()

interface Draft { text: string; clientId?: string }

export default function ChatPage() {
  const id = useAuth(state => state.user?.id)
  return id ? <ChatSession key={id} /> : null
}

function ChatSession() {
  const { t } = useTranslation()
  const user = useAuth((state) => state.user)
  const qc = useQueryClient()
  useDocumentTitle(t('chat.title'))
  const [drafts, setDrafts] = useState(() => new Map<string, Draft>())
  const [filter, setFilter] = useState('')
  const [activeId, setActiveId] = useState<string>()
  const [dialog, setDialog] = useState<'direct' | 'group' | null>(null)
  const list = useQuery({
    queryKey: ['chat', 'conversations'],
    queryFn: ({ signal }) => chatApi.conversations(signal),
    refetchInterval: 4000,
    retry: false,
  })
  const unavailable = isApiError(list.error) && [401, 403, 404].includes(list.error.status)
  const items = unavailable ? [] : list.data?.items ?? []
  const active = items.find(item => item.id === activeId)
  const names = (item: Conversation) => item.kind === 'class' ? t('chat.classRoom') : item.title || t('chat.untitled')
  const visible = items.filter(item => names(item).toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()))
  const updateDraft = (room: string, draft?: Draft, sent?: string) => setDrafts(previous => {
    if (sent && previous.get(room)?.clientId !== sent) return previous
    const next = new Map(previous)
    if (draft?.text) next.set(room, draft)
    else next.delete(room)
    return next
  })

  useEffect(() => {
    if (activeId && items.some((item) => item.id === activeId)) return
    const room = items.find((item) => item.kind === 'class') ?? items[0]
    setActiveId(room?.id)
  }, [items, activeId])

  return <div className="page chat-page">
    <header className="row-between chat-heading">
      <h1 className="page__title">{t('chat.title')}</h1>
      <div className="row-actions">
        <Button size="sm" icon="user" onClick={() => setDialog('direct')}>{t('chat.newDirect')}</Button>
        <Button size="sm" icon="users" onClick={() => setDialog('group')}>{t('chat.newGroup')}</Button>
      </div>
    </header>
    {list.isPending && <div className="chat-skeletons" aria-busy="true" aria-label={t('chat.connecting')}><Skeleton w="40%" h={32} /><Skeleton w="70%" h={32} /></div>}
    {list.isError && !unavailable && !items.length && <StateView icon="alert" title={t('chat.stale')} body={errorMessage(list.error)} action={<Button onClick={() => void list.refetch()}>{t('common.retry')}</Button>} />}
    {unavailable && <StateView icon="lock" title={t('chat.unavailable')} />}
    {!list.isPending && !list.isError && !items.length && <StateView icon="chat" title={t('chat.empty')} />}
    {!!items.length && user && active && <div className="chat-layout" data-single={items.length === 1 || undefined}>
      <aside className="chat-rail" aria-label={t('chat.conversations')}>
        {(items.length > 4 || !!filter) && <Input type="search" value={filter} onChange={e => setFilter(e.target.value)}
          placeholder={t('chat.findConversation')} aria-label={t('chat.findConversation')} />}
        {!visible.length && <p className="muted small" role="status">{t('chat.noConversation')}</p>}
        <ul>{visible.map((item) => <li key={item.id}>
          <button type="button" aria-current={item.id === active.id} onClick={() => setActiveId(item.id)}>
            <span className="chat-rail__title">{names(item)}</span>
            <span className="chat-rail__preview">
              {item.id !== active.id && drafts.get(item.id)?.text.trim()
                ? <><b>{t('chat.draft')}</b> {drafts.get(item.id)?.text}</>
                : item.lastBody === null ? t('chat.noMessages')
                : item.lastSender ? t('chat.preview', { name: item.lastSender, body: item.lastBody || t('chat.removedShort') })
                  : item.lastBody}
            </span>
            {item.unread > 0 && <span className="chat-rail__badge"><Badge tone="solid">{item.unread}</Badge></span>}
          </button>
        </li>)}</ul>
      </aside>
      <Thread key={active.id} conversation={active} me={user.id} draft={drafts.get(active.id)}
        onDraft={(draft, sent) => updateDraft(active.id, draft, sent)}
        onLeft={() => {
          updateDraft(active.id)
          setFilter('')
          qc.setQueryData<ConversationList>(['chat', 'conversations'], old => old && ({ items: old.items.filter(item => item.id !== active.id) }))
          qc.removeQueries({ queryKey: ['chat', 'messages', active.id] })
          setActiveId(undefined)
          void list.refetch()
        }} />
    </div>}
    <NewConversationDialog mode={dialog ?? 'direct'} open={dialog !== null} onClose={() => setDialog(null)}
      onCreated={(created) => {
        // Show the new conversation immediately; the list refresh follows a moment later.
        qc.setQueryData<ConversationList>(['chat', 'conversations'], (old) => old ? { items: [created, ...old.items.filter((item) => item.id !== created.id)] } : old)
        setFilter('')
        setActiveId(created.id)
        void list.refetch()
      }} />
  </div>
}

function Thread({ conversation, me, draft, onDraft, onLeft }: {
  conversation: Conversation
  me: string
  draft?: Draft
  onDraft: (draft?: Draft, sent?: string) => void
  onLeft: () => void
}) {
  const { t } = useTranslation()
  const user = useAuth((state) => state.user)
  const qc = useQueryClient()
  const [before, setBefore] = useState<number>()
  const text = draft?.text ?? ''
  const sendKey = ['chat', 'send', conversation.id]
  const sending = useIsMutating({ mutationKey: sendKey }) > 0
  const [error, setError] = useState('')
  const [following, setFollowing] = useState(true)
  const [confirm, setConfirm] = useState<Message | null>(null)
  const [confirmLeave, setConfirmLeave] = useState(false)
  const [settings, setSettings] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const marked = useRef(0)
  const sendPermission = can(user, 'chat.send')
  const moderate = can(user, 'chat.moderate')

  const query = useQuery({
    queryKey: ['chat', 'messages', conversation.id, before ?? 'latest'],
    queryFn: ({ signal }) => chatApi.messages(conversation.id, before, signal),
    refetchInterval: 4000,
    retry: false,
  })
  const unavailable = isApiError(query.error) && [401, 403, 404].includes(query.error.status)
  const data = unavailable ? undefined : query.data
  const messages = data?.items
  const title = conversation.kind === 'class' ? t('chat.classRoom') : conversation.title

  useLayoutEffect(() => {
    const el = viewport.current
    if (!el || !messages || !following) return
    el.scrollTop = before === undefined ? el.scrollHeight : 0
  }, [messages, following, before])

  const { mutate: markRead } = useMutation({
    mutationFn: (lastId: number) => chatApi.read(conversation.id, lastId),
    onError: (_, id) => { if (id === marked.current) marked.current = 0 },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['chat', 'conversations'] }),
  })
  const latest = messages?.at(-1)?.id ?? 0
  useEffect(() => {
    if (before !== undefined || !following || !latest || latest <= marked.current) return
    const readIfVisible = () => {
      if (document.hidden || latest <= marked.current) return
      marked.current = latest
      markRead(latest)
    }
    readIfVisible()
    document.addEventListener('visibilitychange', readIfVisible)
    return () => document.removeEventListener('visibilitychange', readIfVisible)
  }, [latest, before, following, markRead, query.dataUpdatedAt])

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['chat', 'messages', conversation.id] })
    void qc.invalidateQueries({ queryKey: ['chat', 'conversations'] })
  }
  const send = useMutation({
    mutationKey: sendKey,
    mutationFn: ({ id, body }: { id: string; body: string }) => chatApi.send(conversation.id, id, body),
    onSuccess: (_, { id }) => {
      onDraft(undefined, id)
      setError(''); setBefore(undefined); setFollowing(true)
      refresh()
    },
    onError: (problem) => setError(errorMessage(problem)),
    onSettled: () => requestAnimationFrame(() => composer.current?.focus()),
  })
  const remove = useMutation({
    mutationFn: (id: number) => chatApi.remove(conversation.id, id),
    onSuccess: () => { setConfirm(null); refresh() },
    onError: (problem) => toast.error(errorMessage(problem)),
  })
  const leave = useMutation({
    mutationFn: () => chatApi.leave(conversation.id),
    onSuccess: () => { setConfirmLeave(false); onLeft() },
    onError: (problem) => toast.error(errorMessage(problem)),
  })
  const reload = () => { void qc.invalidateQueries({ queryKey: ['chat', 'conversations'] }); void qc.invalidateQueries({ queryKey: ['chat', 'messages', conversation.id] }) }
  function submit() {
    const body = text.trim()
    if (!body || sending || send.isPending || !sendPermission || unavailable) return
    const id = draft?.clientId ?? createClientId()
    onDraft({ text, clientId: id })
    setError('')
    send.mutate({ body, id })
  }
  function latestPage() {
    setBefore(undefined)
    setFollowing(true)
  }

  return <section className="chat-thread" aria-label={t('chat.messages')}>
    <header className="chat-thread__head">
      <div>
        <h2>{title}</h2>
        {conversation.kind === 'group' && <small>{t('chat.memberCount', { count: conversation.memberIds.length })}</small>}
        {conversation.kind === 'direct' && <small>{t('chat.directConversation')}</small>}
        {conversation.kind === 'class' && <small>{t('chat.classConversation')}</small>}
      </div>
      <div className="row-actions">
        {data?.before && <Button size="sm" variant="ghost" icon="clock" onClick={() => { setBefore(data.before!); setFollowing(true) }}>{t('chat.history')}</Button>}
        {(before !== undefined || !following) && <Button size="sm" icon="arrowDown" onClick={latestPage}>{conversation.unread ? t('chat.newMessages', { count: conversation.unread }) : t('chat.latest')}</Button>}
        {conversation.kind === 'group' && <Button size="sm" variant="ghost" icon="sliders" iconOnly onClick={() => setSettings(true)} aria-label={t('chat.settings')} />}
        {conversation.kind === 'direct' && <Button size="sm" variant="ghost" icon="trash" iconOnly onClick={() => setConfirmLeave(true)} aria-label={t('chat.deleteConversation')} />}
      </div>
    </header>
    <div className="chat-viewport" ref={viewport} tabIndex={0} onScroll={() => {
      if (viewport.current && before === undefined) setFollowing(atEnd(viewport.current))
    }} aria-label={t('chat.messages')}>
      {query.isPending && <div className="chat-skeletons" aria-busy="true" aria-label={t('chat.connecting')}><Skeleton w="50%" h={48} /><Skeleton w="70%" h={48} /></div>}
      {query.isError && !data && <StateView icon="alert" title={t('chat.stale')} body={errorMessage(query.error)} action={<Button onClick={() => void query.refetch()}>{t('common.retry')}</Button>} />}
      {messages && !messages.length && <StateView icon="chat" title={t('chat.empty')} />}
      {!!messages?.length && <ol className="chat-lines" aria-live={before === undefined ? 'polite' : 'off'} aria-relevant="additions">
        {messages.map((message, index) => {
          const previous = messages[index - 1]
          const newDay = !previous || day(previous) !== day(message)
          const owner = message.senderId === me
          return <li key={message.id}>
            {newDay && <div className="chat-day"><time dateTime={message.sentAt}>{formatDate(message.sentAt, { dateStyle: 'long' })}</time></div>}
            <div className={`chat-entry${owner ? ' chat-entry--own' : ''}`}>
              <div className="chat-entry__details">
                <strong>{message.senderName}</strong>
                <time dateTime={message.sentAt} className="num">{formatDate(message.sentAt, { hour: '2-digit', minute: '2-digit' })}</time>
              </div>
              <div className="chat-entry__content">
                <p className="chat-entry__body" data-deleted={message.deleted}>{message.deleted ? t('chat.removed') : message.body}</p>
                {!message.deleted && (moderate || owner && sendPermission) && <Button size="sm" variant="ghost" icon="trash" iconOnly aria-label={t(owner ? 'chat.withdraw' : 'chat.remove')} onClick={() => setConfirm(message)} />}
              </div>
            </div>
          </li>
        })}
      </ol>}
    </div>
    {sendPermission && !unavailable && <form className="chat-composer" onSubmit={(event) => { event.preventDefault(); submit() }}>
      <Textarea ref={composer} aria-label={t('chat.composer')} placeholder={t('chat.composer')} rows={2} maxLength={2000} readOnly={sending} value={text}
        onChange={event => { onDraft({ text: event.target.value }); setError('') }} onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) { event.preventDefault(); submit() }
        }} />
      <Button type="submit" variant="primary" iconRight="arrowRight" disabled={!text.trim() || sending} loading={sending}>{t('chat.send')}</Button>
      <p className={error ? 'field__error' : 'muted small'} role={error ? 'alert' : undefined}>{error || <span>{t('chat.hint')}</span>}<span className="num">{text.length} / 2000</span></p>
    </form>}
    <ConfirmDialog open={confirm !== null} danger title={t(confirm?.senderId === me ? 'chat.withdraw' : 'chat.remove')} body={t('chat.removePrompt')} loading={remove.isPending}
      onConfirm={() => { if (confirm) remove.mutate(confirm.id) }} onClose={() => setConfirm(null)} />
    <ConfirmDialog open={confirmLeave} danger title={t('chat.deleteConversation')} body={t('chat.deleteConversationPrompt')} loading={leave.isPending}
      onConfirm={() => leave.mutate()} onClose={() => setConfirmLeave(false)} />
    <GroupSettings conversation={conversation} open={settings} onClose={() => setSettings(false)}
      onRefresh={() => { reload(); refresh() }} onLeft={onLeft} />
  </section>
}

function PersonPicker({ selected, onToggle, exclude = [] }: { selected: string[]; onToggle: (person: Person) => void; exclude?: string[] }) {
  const { t } = useTranslation()
  const [term, setTerm] = useState('')
  const query = useQuery({ queryKey: ['chat', 'people', term], queryFn: ({ signal }) => chatApi.people(term, signal), retry: false })
  const people = (query.data ?? []).filter((person) => !exclude.includes(person.id))
  return <>
    <Input value={term} onChange={(event) => setTerm(event.target.value)} placeholder={t('chat.searchPeople')} aria-label={t('chat.searchPeople')} />
    {query.isPending ? <div className="chat-people-state" role="status"><Skeleton w="60%" h={28} /><Skeleton w="45%" h={28} /></div>
      : query.isError ? <p role="alert" className="field__error">{errorMessage(query.error)}</p>
      : !people.length ? <p className="muted">{t('chat.noPeople')}</p>
      : <ul className="chat-people">{people.map((person) => <li key={person.id}>
        <button type="button" aria-pressed={selected.includes(person.id)} onClick={() => onToggle(person)}>
          <Avatar name={person.displayName} size={28} />
          <span>{person.displayName}</span>
          {selected.includes(person.id) && <small aria-hidden="true">✓</small>}
        </button>
      </li>)}</ul>}
  </>
}

function NewConversationDialog({ mode, open, onClose, onCreated }: { mode: 'direct' | 'group'; open: boolean; onClose: () => void; onCreated: (conversation: Conversation) => void }) {
  const { t } = useTranslation()
  const [selected, setSelected] = useState<Person[]>([])
  const [title, setTitle] = useState('')
  useEffect(() => {
    if (!open) return
    setSelected([])
    setTitle('')
  }, [open])
  const create = useMutation({
    mutationFn: () => mode === 'direct'
      ? chatApi.direct(selected[0]!.id)
      : chatApi.group(title.trim(), selected.map((person) => person.id)),
    onSuccess: (conversation) => { onCreated(conversation); onClose() },
    onError: (problem) => toast.error(errorMessage(problem)),
  })
  const valid = mode === 'direct' ? selected.length === 1 : selected.length >= 1 && !!title.trim()
  return <Dialog open={open} onClose={onClose} size="md" title={t(mode === 'direct' ? 'chat.newDirect' : 'chat.newGroup')}
    footer={<>
      <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
      <Button variant="primary" loading={create.isPending} disabled={!valid} onClick={() => create.mutate()}>{t('chat.create')}</Button>
    </>}>
    <div className="chat-picker">
      {mode === 'group' && <Field label={t('chat.groupTitle')} hint={t('chat.groupTitleHint')}>
        <Input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={100} required aria-label={t('chat.groupTitle')} />
      </Field>}
      <p className="muted small">{t(mode === 'direct' ? 'chat.pickPerson' : 'chat.pickMembers')}</p>
      <PersonPicker selected={selected.map((person) => person.id)}
        onToggle={(person) => setSelected((current) => mode === 'direct' ? [person]
          : current.some((item) => item.id === person.id) ? current.filter((item) => item.id !== person.id) : [...current, person])} />
    </div>
  </Dialog>
}

function GroupSettings({ conversation, open, onClose, onRefresh, onLeft }: {
  conversation: Conversation
  open: boolean
  onClose: () => void
  onRefresh: () => void
  onLeft: () => void
}) {
  const { t } = useTranslation()
  const me = useAuth((state) => state.user?.id)
  const [title, setTitle] = useState(conversation.title)
  const [adding, setAdding] = useState(false)
  const [selected, setSelected] = useState<Person[]>([])
  const [confirmLeave, setConfirmLeave] = useState(false)
  useEffect(() => { setTitle(conversation.title) }, [conversation.title])
  useEffect(() => { if (!open) { setAdding(false); setSelected([]) } }, [open])

  const rename = useMutation({
    mutationFn: () => chatApi.rename(conversation.id, title.trim()),
    onSuccess: () => { toast.success(t('chat.saved')); onRefresh() },
    onError: (problem) => toast.error(errorMessage(problem)),
  })
  const add = useMutation({
    mutationFn: () => chatApi.addMembers(conversation.id, selected.map((person) => person.id)),
    onSuccess: () => { setSelected([]); setAdding(false); onRefresh() },
    onError: (problem) => toast.error(errorMessage(problem)),
  })
  const remove = useMutation({
    mutationFn: (userId: string) => chatApi.removeMember(conversation.id, userId),
    onSuccess: () => onRefresh(),
    onError: (problem) => toast.error(errorMessage(problem)),
  })
  const leave = useMutation({
    mutationFn: () => chatApi.leave(conversation.id),
    onSuccess: () => { setConfirmLeave(false); onClose(); onLeft() },
    onError: (problem) => toast.error(errorMessage(problem)),
  })
  const members = conversation.memberIds.map((id, index) => ({ id, name: conversation.memberNames[index] || t('chat.unknownMember') }))
  return <>
    <Dialog open={open} onClose={onClose} title={t('chat.settings')} size="md" footer={<>
      <Button variant="danger" onClick={() => setConfirmLeave(true)}>{t('chat.leave')}</Button>
      <Button variant="secondary" onClick={onClose}>{t('common.close')}</Button>
    </>}>
    <div className="chat-settings">
      <Field label={t('chat.groupTitle')}>
        <div className="chat-settings__row">
          <Input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={100} aria-label={t('chat.groupTitle')} />
          <Button loading={rename.isPending} disabled={!title.trim() || title.trim() === conversation.title} onClick={() => rename.mutate()}>{t('chat.save')}</Button>
        </div>
      </Field>
      <section aria-labelledby="chat-members">
        <h3 id="chat-members">{t('chat.members')} <small>{members.length}</small></h3>
        <ul className="chat-settings__members">{members.map((member) => <li key={member.id}>
          <Avatar name={member.name} size={26} />
          <span>{member.name}{member.id === me && <small> · {t('chat.you')}</small>}</span>
          {member.id !== me && <Button size="sm" variant="ghost" icon="close" iconOnly aria-label={t('chat.removeMember', { name: member.name })} onClick={() => remove.mutate(member.id)} />}
        </li>)}</ul>
      </section>
      {adding ? <>
        <PersonPicker selected={selected.map((person) => person.id)} exclude={conversation.memberIds}
          onToggle={(person) => setSelected((current) => current.some((item) => item.id === person.id) ? current.filter((item) => item.id !== person.id) : [...current, person])} />
        <div className="chat-settings__row">
          <Button variant="secondary" onClick={() => { setAdding(false); setSelected([]) }}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={add.isPending} disabled={!selected.length} onClick={() => add.mutate()}>{t('chat.addMembers')}</Button>
        </div>
      </> : <Button variant="secondary" icon="plus" onClick={() => setAdding(true)}>{t('chat.addMembers')}</Button>}
    </div>
  </Dialog>
    <ConfirmDialog open={confirmLeave} danger title={t('chat.leave')} body={t('chat.leavePrompt')} loading={leave.isPending}
      onConfirm={() => leave.mutate()} onClose={() => setConfirmLeave(false)} />
  </>
}
