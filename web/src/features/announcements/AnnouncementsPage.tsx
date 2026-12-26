import { createClientId } from '@/shared/clientId'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { can, useAuth } from '@/features/auth/store'
import { isApiError } from '@/shared/api'
import { useListFilters, usePageLimit } from '@/shared/useListFilters'
import { useDocumentTitle, useUnsavedChanges } from '@/shared/hooks'
import { errorMessage, formatDate } from '@/shared/i18n'
import { Button, Checkbox, ConfirmDialog, Dialog, Field, Icon, Input, LinkButton, Pagination, Skeleton, StateView, Textarea, toast } from '@/shared/ui'
import { announcementApi, type Announcement, type NoticeInput, type NoticeStatus } from './api'
import './announcements.css'

const root = '/center/announcements'
const pageSize = 12
const detailLink = (id: string) => `${root}?notice=${encodeURIComponent(id)}`
const date = (value: string) => formatDate(value, { dateStyle: 'medium' })
const timestamp = (value: string) => formatDate(value, { dateStyle: 'medium', timeStyle: 'short' })

function useText() {
  const { i18n } = useTranslation()
  return (zh: string, en: string) => i18n.language.startsWith('en') ? en : zh
}

function useNotices(scope: NoticeStatus, page: number, size: number, q = '') {
  const userId = useAuth((state) => state.user?.id)
  return useQuery({
    queryKey: ['announcements', userId, 'list', scope, page, size, q],
    queryFn: ({ signal }) => announcementApi.list(scope, page, size, signal, q || undefined),
    enabled: !!userId,
    retry: false, refetchInterval: 60_000,
  })
}

function Pinned() {
  const text = useText()
  return <span className="notice-pin"><Icon name="arrowUp" size={12} />{text('置顶', 'Pinned')}</span>
}

export function Overview() {
  const text = useText()
  const query = useNotices('published', 1, 3)
  if (query.isError || !query.data?.items.length) return null
  return <section className="notice-overview" aria-labelledby="notice-overview-title">
    <header><h2 id="notice-overview-title"><Icon name="announcement" />{text('班级公告', 'Class announcements')}</h2>
      <LinkButton to={root} variant="ghost" size="sm" iconRight="arrowRight">{text('查看全部', 'View all')}</LinkButton></header>
    <ul>{query.data.items.map((item) => <li key={item.id}><Link to={detailLink(item.id)}>
      {item.pinned && <Pinned />}<strong>{item.title}</strong><time dateTime={item.publishedAt}>{date(item.publishedAt)}</time>
    </Link></li>)}</ul>
  </section>
}

function ReadError({ error, retry }: { error: unknown; retry: () => void }) {
  const { t } = useTranslation()
  return <StateView icon="alert" title={t('common.error')} body={errorMessage(error)} action={<Button onClick={retry}>{t('common.retry')}</Button>} />
}

export default function AnnouncementsPage() {
  const userId = useAuth((state) => state.user?.id)
  return <Board key={userId} />
}

function Board() {
  const text = useText()
  const user = useAuth((state) => state.user)
  const manager = can(user, 'announcements.manage')
  const { filter: scope, setFilter, page, setPage, search, setSearch, query: keyword } =
    useListFilters<NoticeStatus>(manager ? ['published', 'withdrawn'] : ['published'], 'published')
  const [editing, setEditing] = useState<Announcement | 'new' | null>(null)
  const [confirm, setConfirm] = useState<Announcement | null>(null)
  const [params, setParams] = useSearchParams()
  const selected = params.get('notice')
  const query = useNotices(scope, page, pageSize, keyword)
  usePageLimit(page, query.data?.total, pageSize, setPage)
  const qc = useQueryClient()
  const prefix = ['announcements', user?.id]
  const detailKey = [...prefix, 'detail', selected]
  const detail = useQuery({
    queryKey: detailKey,
    queryFn: ({ signal }) => announcementApi.read(selected!, signal),
    enabled: !!selected, retry: false, refetchInterval: 60_000,
  })
  const notice = !detail.isError && (detail.data?.status === 'published' || manager) ? detail.data : undefined
  useDocumentTitle(text('班级公告', 'Class announcements'))
  function closeDetail() {
    setParams((current) => {
      const next = new URLSearchParams(current)
      next.delete('notice')
      return next
    }, { replace: true })
  }
  function refresh(item: Announcement) {
    qc.setQueryData([...prefix, 'detail', item.id], item)
    void qc.invalidateQueries({ queryKey: [...prefix, 'list'] })
  }
  const change = useMutation({
    mutationFn: (item: Announcement) => announcementApi.status(item, item.status === 'published' ? 'withdrawn' : 'published'),
    onSuccess: (item) => {
      refresh(item)
      setConfirm(null)
      setParams(item.status === 'withdrawn' ? { filter: 'withdrawn' } : {}, { replace: true })
      toast.success(item.status === 'withdrawn' ? text('公告已撤下', 'Announcement withdrawn') : text('公告已重新发布', 'Announcement republished'))
    },
    onError: (error) => {
      setConfirm(null)
      toast.error(errorMessage(error))
      void qc.invalidateQueries({ queryKey: prefix })
    },
  })

  return <div className="page notice-board">
    <header className="notice-heading">
      <h1 className="page__title">{text('班级公告', 'Class announcements')}</h1>
      {manager && <Button variant="primary" icon="plus" onClick={() => setEditing('new')}>{text('发布公告', 'New announcement')}</Button>}
    </header>
    <div className="list-tools">
      {manager && <div className="segment-control" role="group" aria-label={text('公告状态', 'Announcement status')}>
      {(['published', 'withdrawn'] as const).map((status) => <Button key={status} variant={scope === status ? 'secondary' : 'ghost'}
        size="sm" aria-pressed={scope === status} onClick={() => setFilter(status)}>
        {status === 'published' ? text('已发布', 'Published') : text('已撤下', 'Withdrawn')}
      </Button>)}
    </div>}
      <Input type="search" maxLength={100} aria-label={text('搜索公告', 'Search announcements')}
        placeholder={text('搜索标题、正文或发布人', 'Search title, text or author')} value={search} onChange={e => setSearch(e.target.value)} />
    </div>
    {query.isPending && <Skeleton h={100} />}
    {query.isError && <ReadError error={query.error} retry={() => void query.refetch()} />}
    {query.isSuccess && (query.data.items.length ? <>
      <ul className="notice-list">{query.data.items.map((item) => <li key={item.id}>
        <Link to={{ search: new URLSearchParams([...params, ['notice', item.id]]).toString() }}>
          <span className="notice-list__date" aria-hidden="true"><b>{formatDate(item.publishedAt, { day: '2-digit' })}</b>
            <span>{formatDate(item.publishedAt, { month: 'short' })}</span></span>
          <div className="notice-list__copy">
            <div className="notice-list__title">{item.pinned && <Pinned />}<h2>{item.title}</h2></div>
            <p>{item.body}</p>
            <small>{item.authorName}<span aria-hidden="true"> · </span><time dateTime={item.publishedAt}>{date(item.publishedAt)}</time></small>
          </div><Icon name="chevronRight" size={18} />
        </Link>
      </li>)}</ul>
      {query.data.total > pageSize && <Pagination page={page} pageSize={pageSize} total={query.data.total} onPage={setPage} />}
    </> : keyword ? <StateView icon="search" title={text('没有匹配的公告', 'No matching announcements')}
      action={<Button onClick={() => setSearch('')}>{text('清除搜索', 'Clear search')}</Button>} /> : <StateView icon="announcement" title={scope === 'published' ? text('暂无班级公告', 'No announcements yet') : text('暂无已撤下的公告', 'No withdrawn announcements')} />)}

    {!editing && !confirm && !!selected && <Dialog open title={text('公告详情', 'Announcement')} onClose={closeDetail} size="lg"
      footer={manager && notice && <>
        <Button variant="ghost" onClick={() => setConfirm(notice)}>{notice.status === 'published' ? text('撤下公告', 'Withdraw') : text('重新发布', 'Republish')}</Button>
        <Button variant="secondary" icon="edit" onClick={() => setEditing(notice)}>{text('编辑公告', 'Edit announcement')}</Button>
      </>}>
      {detail.isPending ? <Skeleton h={100} /> : !notice ? <ReadError error={detail.error} retry={() => void detail.refetch()} /> : <article className="notice-reader">
        {notice.pinned && <Pinned />}
        {notice.status === 'withdrawn' && <small className="notice-muted">{text('已撤下，仅管理者可见', 'Withdrawn · managers only')}</small>}
        <h2>{notice.title}</h2><p className="notice-meta">{notice.authorName} · <time dateTime={notice.publishedAt}>{timestamp(notice.publishedAt)}</time></p>
        <p className="notice-reader__body">{notice.body}</p>
      </article>}
    </Dialog>}
    {manager && editing && <Editor key={editing === 'new' ? 'new' : editing.id} initial={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)}
      onSaved={(item) => {
        refresh(item); setEditing(null)
        setParams(item.status === 'withdrawn' ? { filter: 'withdrawn', notice: item.id } : { notice: item.id }, { replace: selected !== null })
      }} />}
    {manager && confirm && <ConfirmDialog open danger={confirm.status === 'published'} loading={change.isPending}
      title={confirm.status === 'published' ? text('撤下这条公告？', 'Withdraw this announcement?') : text('重新发布这条公告？', 'Republish this announcement?')}
      body={confirm.status === 'published' ? text('撤下后仅管理者可以查看。', 'Only managers will be able to read it.') : text('全班成员将可以再次查看这条公告。', 'Class members will be able to read it again.')}
      onClose={() => setConfirm(null)} onConfirm={() => change.mutate(confirm)} />}
  </div>
}

function Editor({ initial, onClose, onSaved }: { initial?: Announcement; onClose: () => void; onSaved: (item: Announcement) => void }) {
  const text = useText()
  const [base, setBase] = useState(initial)
  const [title, setTitle] = useState(initial?.title ?? '')
  const [body, setBody] = useState(initial?.body ?? '')
  const [pinned, setPinned] = useState(initial?.pinned ?? false)
  const [clientId] = useState(createClientId)
  useUnsavedChanges(title !== (base?.title ?? '') || body !== (base?.body ?? '') || pinned !== (base?.pinned ?? false))
  const saved = useMutation({
    mutationFn: (input: NoticeInput) => base ? announcementApi.edit(base, input) : announcementApi.publish(input, clientId),
    onSuccess: (item) => { toast.success(base ? text('公告已保存', 'Changes saved') : text('公告已发布', 'Announcement published')); onSaved(item) },
  })
  const reload = useMutation({
    mutationFn: () => announcementApi.read(base!.id),
    onSuccess: (latest) => { setBase(latest); setTitle(latest.title); setBody(latest.body); setPinned(latest.pinned); saved.reset() },
    onError: (error) => toast.error(errorMessage(error)),
  })
  const conflict = base && isApiError(saved.error) && saved.error.status === 409
  return <Dialog open size="lg" title={base ? text('编辑公告', 'Edit announcement') : text('发布公告', 'New announcement')} onClose={() => { if (!saved.isPending && !reload.isPending) onClose() }}>
    <form className="notice-editor" onSubmit={(event) => { event.preventDefault(); if (!saved.isPending) saved.mutate({ title, body, pinned }) }}>
      <Field label={text('标题', 'Title')}><Input required readOnly={saved.isPending || reload.isPending} maxLength={160} autoFocus value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
      <Field label={text('公告内容', 'Announcement text')}><Textarea required readOnly={saved.isPending || reload.isPending} rows={8} maxLength={12000} value={body} onChange={(event) => setBody(event.target.value)} /></Field>
      {base?.status !== 'withdrawn' && <Checkbox checked={pinned} label={text('在公告栏顶部置顶', 'Pin to the top of the noticeboard')} onChange={(event) => setPinned(event.target.checked)} />}
      {saved.isError && <div role="alert" className="field__error">{errorMessage(saved.error)} {conflict && <Button size="sm" variant="ghost" loading={reload.isPending}
        onClick={() => reload.mutate()}>{text('用最新版本替换当前编辑内容', 'Replace this edit with the latest version')}</Button>}</div>}
      <div className="notice-editor__actions"><Button variant="ghost" onClick={onClose}>{text('取消', 'Cancel')}</Button>
        <Button type="submit" variant="primary" disabled={!title.trim() || !body.trim() || !!conflict || reload.isPending} loading={saved.isPending}>
          {base ? text('保存修改', 'Save changes') : text('发布公告', 'Publish announcement')}
        </Button></div>
    </form>
  </Dialog>
}
