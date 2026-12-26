import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import DOMPurify from 'dompurify'
import { Link, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useListOrigin } from '@/shared/useListFilters'
import { useAuth } from '@/features/auth/store'
import { ApiError } from '@/shared/api/errors'
import { useDocumentTitle, useUnsavedChanges } from '@/shared/hooks'
import { errorMessage, fieldErrors } from '@/shared/i18n'
import { Button, Field, Icon, Input, LinkButton, Spinner, StateView, Switch, Textarea, toast } from '@/shared/ui'
import { externalSpaceUrl, spaceApi, spaceModes, spacePath, spaceTemplates, type PersonalSpace, type SpaceDraft } from './api'
import './personal-space.css'

const editPath = '/center/space'
const maxUpload = 1024 * 1024

function useSpaceText() {
  const { i18n } = useTranslation()
  return (zh: string, en: string) => i18n.language.startsWith('en') ? en : zh
}

function StaticDocument({ html, title }: { html: string; title: string }) {
  const document = useMemo(() => {
    const safe = DOMPurify.sanitize(html, {
      WHOLE_DOCUMENT: true,
      FORBID_TAGS: ['base', 'link', 'meta', 'form', 'iframe', 'frame', 'object', 'embed', 'svg', 'math'],
      FORBID_ATTR: ['href', 'srcset', 'action', 'formaction', 'autoplay'],
    })
    return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; base-uri 'none'; form-action 'none'">${safe}`
  }, [html])
  return <iframe className="personal-space__document" sandbox="" referrerPolicy="no-referrer" title={title} srcDoc={document} />
}

function SpaceTemplate({ draft, displayName, preview = false }: { draft: SpaceDraft; displayName: string; preview?: boolean }) {
  const title = draft.title.trim() || displayName
  const Heading = preview ? 'h3' : 'h1'
  return <article className="personal-space__page" data-template={draft.template}>
    <header>
      <div className="personal-space__ornament" aria-hidden="true" />
      <Heading>{title}</Heading>
      {title !== displayName && <p>{displayName}</p>}
    </header>
    {draft.intro && <p className="personal-space__intro">{draft.intro}</p>}
  </article>
}

export default function PersonalSpacePage() {
  const text = useSpaceText()
  const { listUrl } = useListOrigin('/spaces')
  const { id = '' } = useParams()
  const userId = useAuth((state) => state.user?.id)
  const authStatus = useAuth((state) => state.status)
  const query = useQuery({ queryKey: ['personal-space', 'view', id, userId], queryFn: ({ signal }) => spaceApi.read(id, signal), enabled: authStatus !== 'booting', retry: false, gcTime: 0 })
  const space = query.data
  const title = space?.title || space?.displayName || text('个人空间', 'Personal space')
  const destination = space?.mode === 'link' ? externalSpaceUrl(space.destination) : undefined
  useDocumentTitle(title)
  // Link-mode spaces are a redirect to the member's own homepage, not a card that needs a click.
  useEffect(() => {
    if (destination) window.location.replace(destination)
  }, [destination])
  if (destination) return <main className="personal-space personal-space--redirect">
    <p role="status">{text('正在前往外部主页…', 'Redirecting to the external homepage…')}</p>
    <a className="btn btn-secondary" href={destination} rel="noopener noreferrer">
      {text('如果没有自动跳转，点此继续', 'Continue if you are not redirected')}
    </a>
  </main>
  return <main className="personal-space">
    <nav className="personal-space__nav" aria-label={text('个人空间导航', 'Personal space navigation')}>
      <Link to="/"><Icon name="arrowLeft" />{text('返回站点', 'Back to site')}</Link>
      <Link to={listUrl}><Icon name="users" />{text('同学空间', 'Class spaces')}</Link>
      {space && userId === space.userId && <Link to={editPath}><Icon name="user" />{text('编辑我的空间', 'Edit my space')}</Link>}
    </nav>
    {query.isPending ? <div className="personal-space__state" role="status" aria-label={text('加载中', 'Loading')}><Spinner /></div>
      : query.isError ? <StateView icon="search" title={query.error instanceof ApiError && query.error.status === 404 ? text('个人空间暂不可访问', 'This space is unavailable') : errorMessage(query.error)}
        action={<LinkButton to="/" variant="secondary">{text('返回首页', 'Back to home')}</LinkButton>} />
      : space && <>
        {userId === space.userId && !space.isPublic && <p className="personal-space__private"><Icon name="lock" size={14} />{text('仅自己可见', 'Only visible to you')}</p>}
        {space.mode === 'html' && space.html ? <StaticDocument html={space.html} title={title} /> : (
          <SpaceTemplate draft={space} displayName={space.displayName} />
        )}
      </>}
  </main>
}

function SpaceEditor({ space, refresh }: { space: PersonalSpace; refresh: () => void }) {
  const text = useSpaceText()
  const client = useQueryClient()
  const [draft, setDraft] = useState<SpaceDraft>(space)
  const [fileError, setFileError] = useState('')
  const [copyError, setCopyError] = useState('')
  const [reading, setReading] = useState(false)
  const [filename, setFilename] = useState('')
  const save = useMutation({ mutationFn: spaceApi.save, onSuccess: (updated) => {
    client.setQueryData(['personal-space', 'mine', updated.userId], updated)
    void client.invalidateQueries({ queryKey: ['personal-space', 'view', updated.username] })
    void client.invalidateQueries({ queryKey: ['personal-space', 'directory'] })
    toast.success(text('已保存个人空间', 'Personal space saved'))
  } })
  const dirty = (['mode', 'template', 'title', 'intro', 'html', 'destination', 'isPublic'] as const).some(key => draft[key] !== space[key])
  useUnsavedChanges(dirty)
  const fields = fieldErrors(save.error)
  const destination = externalSpaceUrl(draft.destination)
  const invalidLink = draft.mode === 'link' && !destination
  const edit = <K extends keyof SpaceDraft>(key: K, value: SpaceDraft[K]) => setDraft((current) => ({ ...current, [key]: value }))
  const labels = { template: text('内置模板', 'Template'), html: text('上传 HTML', 'Upload HTML'), link: text('外部主页', 'External page') }
  const link = spacePath(space.username)

  async function chooseFile(file?: File) {
    if (!file) return
    setFileError('')
    if (!/\.html?$/i.test(file.name) || !file.size || file.size > maxUpload) {
      setFileError(text('请选择不超过 1 MB 的 HTML 文件', 'Choose an HTML file of up to 1 MB'))
      return
    }
    setReading(true)
    try {
      const html = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      edit('html', html)
      setFilename(file.name)
    } catch { setFileError(text('无法读取 UTF-8 HTML 文件', 'The file could not be read as UTF-8 HTML')) }
    finally { setReading(false) }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (reading || save.isPending || invalidLink) return
    if (draft.mode === 'html' && (!draft.html?.trim() || fileError)) {
      setFileError(text('请先选择 HTML 文件', 'Choose an HTML file first'))
      return
    }
    save.mutate(draft)
  }

  return <>
    <div className="space-editor__links">
      <LinkButton to={link} variant="secondary" icon="externalLink">{text('查看空间', 'View space')}</LinkButton>
      <LinkButton to="/spaces" variant="ghost" icon="users">{text('同学空间', 'Class spaces')}</LinkButton>
      <Button variant="ghost" icon="copy" disabled={!space.isPublic} onClick={async () => {
        setCopyError('')
        try { await navigator.clipboard.writeText(new URL(link, window.location.href).href); toast.success(text('已复制链接', 'Link copied')) }
        catch { setCopyError(new URL(link, window.location.href).href) }
      }}>{text('复制公开链接', 'Copy public link')}</Button>
    </div>
    {copyError && <p className="space-editor__share" role="status">{copyError}</p>}
    <div className="space-editor__content">
    <form className="space-editor__form" onSubmit={submit}>
      {save.isError && <p className="form-error" role="alert">{errorMessage(save.error)} {save.error instanceof ApiError && save.error.status === 409 && <Button size="sm" onClick={refresh}>{text('加载已保存版本', 'Load saved version')}</Button>}</p>}
      <fieldset disabled={save.isPending || reading}>
        <legend>{text('展示方式', 'Page format')}</legend>
        <div className="space-editor__options">{spaceModes.map((mode) => <label key={mode}><input type="radio" name="space-mode" value={mode} checked={draft.mode === mode} onChange={() => edit('mode', mode)} />{labels[mode]}</label>)}</div>
        {draft.mode === 'template' && (
          <fieldset>
            <legend>{text('模板', 'Template')}</legend>
            <div className="space-editor__options">{spaceTemplates.map((template) => <label key={template}><input type="radio" name="space-template" value={template} checked={draft.template === template} onChange={() => edit('template', template)} />{template === 'notebook' ? text('便签簿', 'Notebook') : text('个人海报', 'Poster')}</label>)}</div>
          </fieldset>
        )}
        {draft.mode === 'html' && <Field label={text('HTML 文件', 'HTML file')} error={fileError || fields.html} hint={filename || (draft.html ? text('已上传 HTML 文件', 'HTML file saved') : text('最多 1 MB。支持内联样式和内嵌资源。', 'Up to 1 MB. Inline styles and embedded assets are supported.'))}>
          <Input type="file" accept=".html,.htm,text/html" onChange={event => { void chooseFile(event.target.files?.[0]); event.target.value = '' }} />
        </Field>}
        {draft.mode === 'link' && <Field label={text('外部主页网址', 'External homepage URL')} error={invalidLink && draft.destination ? text('请输入有效的 http 或 https 地址。', 'Enter a valid HTTP or HTTPS address.') : fields.destination}>
          <Input type="url" value={draft.destination ?? ''} onChange={(event) => edit('destination', event.target.value)} maxLength={2048} placeholder="https://" required />
        </Field>}
        <Field label={text('空间标题', 'Space title')} error={fields.title}><Input value={draft.title} onChange={(event) => edit('title', event.target.value)} maxLength={100} placeholder={space.displayName} /></Field>
        {draft.mode !== 'html' && <Field label={text('空间简介', 'Introduction')} error={fields.intro}><Textarea value={draft.intro} onChange={(event) => edit('intro', event.target.value)} maxLength={2000} rows={5} /></Field>}
        <Switch label={text('公开访问并列入同学空间', 'Publish and list in class spaces')} checked={draft.isPublic} onChange={(event) => edit('isPublic', event.target.checked)} />
      </fieldset>
      <div className="row-gap">
        <Button type="submit" variant="primary" loading={save.isPending} disabled={reading || invalidLink || draft.mode === 'html' && !!fileError}>{text('保存空间', 'Save space')}</Button>
        {(dirty || fileError) && <Button disabled={reading || save.isPending} onClick={() => {
          setDraft(space); setFileError(''); setFilename(''); save.reset()
        }}>{text('撤销更改', 'Discard changes')}</Button>}
      </div>
    </form>
    <section className="space-preview" aria-labelledby="space-preview-title">
      <div className="row-between">
        <h2 id="space-preview-title" className="page__h">{text('空间预览', 'Preview')}</h2>
        <span className="muted small">{dirty ? text('尚未保存', 'Unsaved') : draft.isPublic ? text('公开', 'Public') : text('仅自己可见', 'Private')}</span>
      </div>
      {draft.mode === 'template' && <SpaceTemplate draft={draft} displayName={space.displayName} preview />}
      {draft.mode === 'html' && (draft.html
        ? <StaticDocument html={draft.html} title={text('HTML 预览', 'HTML preview')} />
        : <StateView icon="web" title={text('选择 HTML 文件后在此预览', 'Choose an HTML file to preview it here')} />)}
      {draft.mode === 'link' && <div className="space-preview__link"><Icon name="externalLink" size={24} />
        <strong>{draft.title.trim() || space.displayName}</strong>
        <p>{destination || text('填写外部主页网址后在此确认', 'Enter an external URL to check it here')}</p>
        {destination && <a href={destination} target="_blank" rel="noopener noreferrer">{text('在新标签页查看', 'Open in a new tab')}</a>}
      </div>}
    </section>
    </div>
  </>
}

export function PersonalSpaceSettings() {
  const text = useSpaceText()
  const userId = useAuth((state) => state.user?.id)
  const query = useQuery({ queryKey: ['personal-space', 'mine', userId], queryFn: ({ signal }) => spaceApi.mine(signal), enabled: !!userId, gcTime: 0 })
  useDocumentTitle(text('我的个人空间', 'My personal space'))
  return <section className="space-editor page">
    <header><h1 className="page__title">{text('我的个人空间', 'My personal space')}</h1></header>
    {query.isPending ? <div role="status" aria-label={text('加载中', 'Loading')}><Spinner /></div>
      : query.isError ? <StateView icon="alert" title={errorMessage(query.error)} action={<Button onClick={() => void query.refetch()}>{text('重试', 'Retry')}</Button>} />
      : <SpaceEditor key={`${query.data.userId}:${query.data.version}`} space={query.data} refresh={() => void query.refetch()} />}
  </section>
}
