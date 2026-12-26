import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { can, useAuth } from '@/features/auth/store'
import { useListFilters, useListOrigin, usePageLimit } from '@/shared/useListFilters'
import { useDocumentTitle, useUnsavedChanges } from '@/shared/hooks'
import { isApiError } from '@/shared/api/errors'
import { errorMessage, fieldErrors, formatDate } from '@/shared/i18n'
import { Badge, Button, ConfirmDialog, Field, Icon, Input, LinkButton, Pagination, Select, Skeleton, StateView, Textarea, toast } from '@/shared/ui'
import { blogApi, type Article, type ArticleFormat, type ArticleInput, type ArticleSummary } from './api'
import { BlogContent, BlogMedia } from './BlogContent'
import { BlogComments } from './BlogComments'
import './blog.css'

const root = '/center/blog'

export default function BlogPage() {
  const { t } = useTranslation()
  const user = useAuth((state) => state.user)
  useDocumentTitle(t('blog.title'))
  return <Routes key={user?.id}>
    <Route index element={<BlogIndex />} />
    <Route path="new" element={can(user, 'blog.write') ? <Editor /> : <BlogUnavailable />} />
    <Route path=":id" element={<ArticleRoute />} />
    <Route path=":id/edit" element={<ArticleRoute editing />} />
    <Route path="*" element={<BlogUnavailable />} />
  </Routes>
}

function BlogUnavailable({ error, retry }: { error?: unknown; retry?: () => void }) {
  const { listUrl } = useListOrigin(root)
  const { t } = useTranslation()
  return <div className="page blog-page">
    <LinkButton to={listUrl} variant="ghost" icon="arrowLeft">{t('blog.back')}</LinkButton>
    <StateView icon="alert" title={t('common.error')} body={error ? errorMessage(error) : undefined} action={retry && <Button onClick={retry}>{t('common.retry')}</Button>} />
  </div>
}

function BlogIndex() {
  const { t } = useTranslation()
  const user = useAuth((state) => state.user)
  const { filter: scope, setFilter, search, setSearch, page, setPage, query: term, listState } = useListFilters(['published', 'mine'] as const, 'published')
  const query = useQuery({ queryKey: ['blog', user?.id, scope, term, page], queryFn: ({ signal }) => blogApi.list(scope, term, page, signal) })
  usePageLimit(page, query.data?.total, query.data?.pageSize ?? 12, setPage)
  return <div className="page blog-page">
    <header className="row-between blog-heading">
      <h1 className="page__title">{t('blog.title')}</h1>
      {can(user, 'blog.write') && <LinkButton to={`${root}/new`} state={listState} variant="primary" icon="edit">{t('blog.new')}</LinkButton>}
    </header>
    <div className="list-tools">
      <div className="segment-control" role="group" aria-label={t('blog.title')}>
        {(['published', 'mine'] as const).map((tab) => <Button key={tab} variant={scope === tab ? 'secondary' : 'ghost'} aria-pressed={scope === tab} onClick={() => setFilter(tab)}>{t(`blog.${tab}`)}</Button>)}
      </div>
      <Input type="search" maxLength={100} aria-label={t('blog.search')} placeholder={t('blog.search')} value={search} onChange={event => setSearch(event.target.value)} />
    </div>
    {query.isPending && <div className="blog-skeletons" aria-busy="true"><Skeleton h={64} /><Skeleton h={64} /></div>}
    {query.isError && <StateView icon="alert" title={t('common.error')} body={errorMessage(query.error)} action={<Button onClick={() => void query.refetch()}>{t('common.retry')}</Button>} />}
    {query.data && <>
      {query.data.items.length ? <ul className="blog-list">
        {query.data.items.map((item) => <li key={item.id}>
          <Link to={`${root}/${item.id}`} state={listState} className="blog-list__link">
            <div>
              <h2>{item.title}</h2>
              {item.summary && <p>{item.summary}</p>}
              <ArticleMeta item={item} />
            </div>
            <Icon name="chevronRight" />
          </Link>
        </li>)}
      </ul> : <StateView icon={term ? 'search' : 'file'} title={t(term ? 'blog.noMatch' : scope === 'mine' ? 'blog.mineEmpty' : 'blog.empty')}
        action={term ? <Button onClick={() => setSearch('')}>{t('common.clearSearch')}</Button> : undefined} />}
      {query.data.total > query.data.pageSize && <Pagination page={page} pageSize={query.data.pageSize} total={query.data.total} onPage={setPage} />}
    </>}
  </div>
}

function ArticleMeta({ item }: { item: ArticleSummary }) {
  const { t } = useTranslation()
  const date = item.publishedAt ?? item.updatedAt
  return <div className="blog-meta"><span>{item.authorName}</span><time dateTime={date}>{formatDate(date)}</time>{!item.publishedAt && <Badge>{t('blog.draft')}</Badge>}</div>
}

function ArticleRoute({ editing }: { editing?: boolean }) {
  const { id = '' } = useParams()
  const user = useAuth((state) => state.user)
  const valid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)
  const query = useQuery({ queryKey: ['blog', user?.id, 'article', id], queryFn: ({ signal }) => blogApi.read(id, signal), enabled: valid })
  if (!valid || query.isError) return <BlogUnavailable error={query.error} retry={valid ? () => void query.refetch() : undefined} />
  if (query.isPending) return <div className="page blog-page blog-skeletons" aria-busy="true"><Skeleton w="55%" h={42} /><Skeleton h={160} /></div>
  if (editing) return can(user, 'blog.write') && query.data.info.authorId === user?.id ? <Editor key={id} article={query.data} /> : <BlogUnavailable />
  return <ArticleDetail key={id} article={query.data} />
}

function ArticleDetail({ article }: { article: Article }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { listUrl, listState } = useListOrigin(root)
  const qc = useQueryClient()
  const user = useAuth((state) => state.user)
  const [confirm, setConfirm] = useState<'delete' | 'draft' | null>(null)
  const { info, body } = article
  const owner = info.authorId === user?.id && can(user, 'blog.write')
  const canRemove = owner || !!info.publishedAt && can(user, 'blog.moderate')
  const action = useMutation({
    mutationFn: async (mode: 'delete' | 'draft') => {
      if (mode === 'delete') { await blogApi.remove(info); return null }
      return blogApi.save(info.id, { title: info.title, summary: info.summary, body, format: article.format, version: info.version, published: false })
    },
    onSuccess: (result) => {
      setConfirm(null)
      if (result) qc.setQueryData(['blog', user?.id, 'article', info.id], result)
      else { qc.removeQueries({ queryKey: ['blog', user?.id, 'article', info.id] }); navigate(listUrl, { replace: true }) }
      void qc.invalidateQueries({ queryKey: ['blog', user?.id] })
      toast.success(t(result ? 'blog.saved' : 'blog.removed'))
    },
    onError: (error) => { toast.error(errorMessage(error)); void qc.invalidateQueries({ queryKey: ['blog', user?.id, 'article', info.id] }) },
  })
  return <div className="page blog-page">
    <div className="row-between blog-heading">
      <LinkButton to={listUrl} variant="ghost" icon="arrowLeft">{t('blog.back')}</LinkButton>
      <div className="row-actions">
        {owner && <LinkButton to={`${root}/${info.id}/edit`} state={listState} size="sm" icon="edit">{t('blog.edit')}</LinkButton>}
        {owner && info.publishedAt && <Button size="sm" variant="ghost" onClick={() => setConfirm('draft')}>{t('blog.unpublish')}</Button>}
        {canRemove && <Button size="sm" variant="ghost" icon="trash" iconOnly aria-label={t('blog.remove')} onClick={() => setConfirm('delete')} />}
      </div>
    </div>
    <article className="blog-article">
      <header><h1 className="page__title">{info.title}</h1><ArticleMeta item={info} />{info.summary && <p className="blog-article__summary">{info.summary}</p>}</header>
      {body && <BlogContent body={body} format={article.format} />}
      {!!article.attachments?.length && <section className="blog-attachments" aria-label={t('blog.attachments')}>
        {article.attachments.map((item) => <BlogMedia key={item.id} postId={info.id} item={item} />)}
      </section>}
    </article>
    {info.publishedAt && <BlogComments postId={info.id} />}
    <ConfirmDialog open={confirm !== null} danger={confirm === 'delete'} title={t(confirm === 'draft' ? 'blog.unpublish' : 'blog.remove')}
      body={confirm === 'draft' ? t('blog.unpublishPrompt') : t('blog.removePrompt', { title: info.title })} loading={action.isPending}
      onConfirm={() => { if (confirm) action.mutate(confirm) }} onClose={() => setConfirm(null)} />
  </div>
}

function Editor({ article }: { article?: Article }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { listUrl, listState } = useListOrigin(root)
  const qc = useQueryClient()
  const user = useAuth((state) => state.user)
  const [draft, setDraft] = useState<ArticleInput>(() => ({ title: article?.info.title ?? '', summary: article?.info.summary ?? '', body: article?.body ?? '', published: !!article?.info.publishedAt, format: article?.format ?? (article ? 'text' : 'markdown') }))
  const [baseline, setBaseline] = useState(draft)
  const [saved, setSaved] = useState(article?.info)
  const changed = draft.title !== baseline.title || draft.summary !== baseline.summary || draft.body !== baseline.body || draft.format !== baseline.format
  const [discard, setDiscard] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const [attachments, setAttachments] = useState(article?.attachments ?? [])
  const [preview, setPreview] = useState(false)
  const [progress, setProgress] = useState<{ file: string; percent: number }>()
  const abortUpload = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => abortUpload.current?.abort(), [])
  const published = !!article?.info.publishedAt
  const hasContent = !!draft.body.trim() || attachments.length > 0
  const save = useMutation({
    mutationFn: (publish: boolean) => blogApi.save(saved?.id, { ...draft, version: saved?.version, published: publish }),
    onSuccess: (result) => {
      qc.setQueryData(['blog', user?.id, 'article', result.info.id], result)
      void qc.invalidateQueries({ queryKey: ['blog', user?.id] })
      navigate(`${root}/${result.info.id}`, { replace: true, state: listState })
      toast.success(t('blog.saved'))
    },
  })
  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      const controller = new AbortController()
      abortUpload.current = controller
      let id = saved?.id
      if (!id) {
        const initial = await blogApi.save(undefined, { ...draft, published: false })
        id = initial.info.id
        setSaved(initial.info)
        setBaseline(draft)
        void qc.invalidateQueries({ queryKey: ['blog', user?.id] })
      }
      for (const file of files) {
        if (controller.signal.aborted) break
        setProgress({ file: file.name, percent: 0 })
        const attachment = await blogApi.upload(id, file, (loaded, total) => {
          setProgress({ file: file.name, percent: Math.min(100, Math.round(loaded * 100 / Math.max(total, 1))) })
        }, controller.signal)
        setAttachments((current) => [...current, attachment])
      }
    },
    onSettled: () => { setProgress(undefined); void qc.invalidateQueries({ queryKey: ['blog', user?.id] }) },
  })
  const remove = useMutation({
    mutationFn: (id: string) => blogApi.removeAttachment(saved!.id, id),
    onSuccess: (_, id) => setAttachments((current) => current.filter((item) => item.id !== id)),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['blog', user?.id] }),
  })
  const busy = save.isPending || upload.isPending || remove.isPending
  useUnsavedChanges(changed || upload.isPending)
  const issue = save.error ?? upload.error ?? remove.error
  const issueText = isApiError(issue) && issue.code.startsWith('blog.') ? t(issue.code) : errorMessage(issue)
  const fields = save.error ? fieldErrors(save.error) : {}
  return <div className="page blog-page">
    <Button variant="ghost" icon="arrowLeft" disabled={busy}
      onClick={() => changed ? setDiscard(true) : navigate(article ? root + '/' + article.info.id : listUrl, { state: listState })}>
      {t(article ? 'common.cancel' : 'blog.back')}
    </Button>
    <ConfirmDialog danger open={discard} title={t('blog.unsaved')} body={t('blog.unsavedHint')} confirmLabel={t('blog.discard')}
      onClose={() => setDiscard(false)} onConfirm={() => navigate(saved ? root + '/' + saved.id : listUrl, { state: listState })} />
    <form className="blog-editor" onSubmit={(event) => {
      event.preventDefault()
      const submitter = (event.nativeEvent as SubmitEvent).submitter
      const publish = published || submitter?.getAttribute('value') === 'publish'
      if (draft.title.trim() && (!publish || hasContent) && !busy) { upload.reset(); remove.reset(); save.mutate(publish) }
    }}>
      <h1 className="page__title">{t(article ? 'blog.edit' : 'blog.new')}</h1>
      <Field label={t('blog.titleField')} error={fields.title}><Input required maxLength={160} readOnly={busy} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></Field>
      <Field label={t('blog.summaryField')} error={fields.summary}><Input maxLength={280} readOnly={busy} value={draft.summary} onChange={(e) => setDraft({ ...draft, summary: e.target.value })} /></Field>
      <Field label={t('blog.format')}>
        <Select disabled={busy} value={draft.format} onChange={(e) => setDraft({ ...draft, format: e.target.value as ArticleFormat })}>
          <option value="markdown">Markdown</option><option value="html">HTML</option><option value="text">{t('blog.plainText')}</option>
        </Select>
      </Field>
      <div className="blog-writing" data-preview={preview && !!draft.body.trim() || undefined}>
      <Field label={t('blog.body')} error={fields.body} hint={draft.format === 'text' ? undefined : t('blog.richHint')}>
        <Textarea rows={12} maxLength={16000} readOnly={busy} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
      </Field>
      {preview && !!draft.body.trim() && <section className="blog-preview" aria-label={t('blog.preview')}><BlogContent body={draft.body} format={draft.format} /></section>}
      </div>
      <div className="blog-writing__tools">
        <Button size="sm" type="button" icon="eye" disabled={!draft.body.trim()} onClick={() => setPreview(!preview)} aria-expanded={preview && !!draft.body.trim()}>{t(preview ? 'blog.hidePreview' : 'blog.preview')}</Button>
        <span className="small muted num">{draft.body.length} / 16000</span>
      </div>
      <section className="blog-attachment-editor" aria-label={t('blog.attachments')}>
        <Field label={t('blog.upload')} hint={t(saved ? 'blog.mediaHint' : 'blog.mediaDraftHint')}>
          <Input type="file" multiple accept=".jpg,.jpeg,.png,.gif,.webp,.mp4,.webm,.mp3,.m4a,.wav,.ogg,.opus,.flac" disabled={!draft.title.trim() || busy || attachments.length >= 12} onChange={(e) => {
            const files = Array.from(e.target.files ?? [])
            e.target.value = ''
            setUploadError('')
            if (files.length + attachments.length > 12) { setUploadError(t('blog.tooManyFiles', { count: 12 - attachments.length })); return }
            if (files.length && !busy) { save.reset(); remove.reset(); upload.mutate(files) }
          }} />
        </Field>
        {uploadError && <p className="field__error" role="alert">{uploadError}</p>}
        {published && <p>{t('blog.mediaPublishedHint')}</p>}
        {progress && <label className="blog-progress"><span>{progress.file} · {progress.percent}%</span><progress max={100} value={progress.percent} /></label>}
        {attachments.length > 0 && <ul className="blog-attachment-list">
          {attachments.map((item) => <li key={item.id}>
            <span>{item.name}</span>
            <Button size="sm" variant="ghost" type="button" icon="trash" iconOnly aria-label={t('blog.removeAttachment', { name: item.name })} disabled={busy} onClick={() => { save.reset(); upload.reset(); remove.mutate(item.id) }} />
          </li>)}
        </ul>}
      </section>
      {issue && <p role="alert" className="field__error">{issueText}</p>}
      <div className="row-actions blog-editor__actions">
        {!published && <Button type="submit" value="draft" disabled={!draft.title.trim() || busy} loading={save.isPending && save.variables === false}>{t('blog.saveDraft')}</Button>}
        <Button type="submit" value="publish" variant="primary" disabled={!draft.title.trim() || !hasContent || busy} loading={save.isPending && save.variables === true}>{t(published ? 'blog.saveChanges' : 'blog.publish')}</Button>
      </div>
    </form>
  </div>
}
