import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { MEETINGS_PATH } from '@/features/class-center/paths'
import { speechApi, type SpeechSessionStatus } from '@/shared/api'
import { can, useAuth } from '@/features/auth/store'
import { useListFilters, usePageLimit } from '@/shared/useListFilters'
import { useDocumentTitle } from '@/shared/hooks'
import { errorMessage, formatDate } from '@/shared/i18n'
import { Button, Icon, Input, Select, Pagination, Skeleton, StateView } from '@/shared/ui'
import { SessionDetail } from './SessionDetail'
import { sessionsKey, StatusBadge } from './shared'
import { SessionEditor } from './SessionEditor'
import './queue.css'

export function QueueListPage() {
  const { t, i18n } = useTranslation()
  const en = i18n.language.startsWith('en')
  const user = useAuth((state) => state.user)
  const manage = can(user, 'speech.manage')
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  useDocumentTitle(t('queue.title'))
  const statuses: SpeechSessionStatus[] = manage ? ['draft', 'open', 'running', 'closed'] : ['open', 'running', 'closed']
  const { page, setPage, filter, setFilter, search, setSearch, query, reset, listState } = useListFilters(['all', ...statuses] as const, 'all')
  const options = { page, pageSize: 12, q: query || undefined, status: filter === 'all' ? undefined : filter }
  const q = useQuery({
    queryKey: [...sessionsKey(page), user?.id, manage, query, filter],
    queryFn: () => manage ? speechApi.adminSessions(options) : speechApi.sessions(options),
    refetchInterval: () => (document.hidden ? false : 10_000),
  })

  usePageLimit(page, q.data?.total, 12, setPage)
  const filtered = query || filter !== 'all'

  return (
      <div className="qpage page">
        <div className="row-between"><h1 className="page__title">{t('queue.sessions')}</h1>{manage && <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>{en ? 'Create meeting' : '新建班会'}</Button>}</div>
        <div className="list-tools">
          <Input type="search" value={search} onChange={e => setSearch(e.target.value)} maxLength={100}
            aria-label={en ? 'Find meetings' : '搜索班会'} placeholder={en ? 'Search meeting titles' : '搜索班会名称'} />
          <Select value={filter} onChange={e => setFilter(e.target.value as typeof filter)} aria-label={en ? 'Meeting status' : '班会状态'}>
            <option value="all">{en ? 'All statuses' : '全部状态'}</option>
            {statuses.map(status => <option key={status} value={status}>{t('queue.status.' + status)}</option>)}
          </Select>
        </div>
        <div className="qlist">
          {q.isPending && Array.from({ length: 3 }, (_, i) => <Skeleton key={i} h={72} />)}
          {q.isError && (
            <StateView icon="alert" title={t('common.error')} body={errorMessage(q.error)} action={<Button onClick={() => void q.refetch()}>{t('common.retry')}</Button>} />
          )}
          {q.data && q.data.items.length === 0 && (filtered
            ? <StateView icon="search" title={en ? 'No matching meetings' : '没有匹配的班会'} action={<Button onClick={reset}>{en ? 'Clear filters' : '清除筛选'}</Button>} />
            : <StateView icon="mic" title={t('queue.noSessions')} body={t('queue.noSessionsBody')} />)}
          {q.data?.items.map((s) => (
            <Link key={s.id} to={`${MEETINGS_PATH}/${s.id}`} state={listState} className="qrow">
              <span className="qrow__date num">
                <b>{formatDate(s.date, { day: 'numeric' })}</b>
                {formatDate(s.date, { month: 'short' })}
              </span>
              <span className="qrow__main">
                <span className="qrow__title">{s.title}</span>
                <span className="qrow__sub">
                  {t('queue.entries', { count: s.entryCount })} · {t('queue.slotMinutes', { n: s.slotMinutes })}
                </span>
              </span>
              <StatusBadge status={s.status} />
              <Icon name="arrowRight" size={16} />
            </Link>
          ))}
        </div>
        {q.data && q.data.total > 12 && <Pagination page={page} pageSize={12} total={q.data.total} onPage={setPage} />}
        {creating && <SessionEditor onClose={() => setCreating(false)} onSaved={(session) => navigate(`${MEETINGS_PATH}/${session.id}`, { state: listState })} />}
      </div>
  )
}

export function QueueSessionPage() {
  const { sessionId = '' } = useParams()
  return (
      <div className="qpage page">
        <SessionDetail sessionId={sessionId} />
      </div>
  )
}
