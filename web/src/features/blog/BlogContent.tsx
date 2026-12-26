import { useEffect, useMemo, useRef, useState } from 'react'
import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { useTranslation } from 'react-i18next'
import { isApiError } from '@/shared/api/errors'
import { errorMessage } from '@/shared/i18n'
import { Button } from '@/shared/ui'
import { blogApi, type ArticleFormat, type BlogAttachment } from './api'

const articleTags = [
  'a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'code', 'dd', 'del', 'details', 'div', 'dl', 'dt',
  'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'kbd', 'li', 'mark', 'ol', 'p', 'pre', 's',
  'small', 'span', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'th', 'thead', 'tr', 'u', 'ul',
]

export function articleMarkup(body: string, format: Exclude<ArticleFormat, 'text'>) {
  const value = format === 'markdown' ? marked.parse(body, { async: false, gfm: true }) : body
  return DOMPurify.sanitize(value, {
    ALLOWED_TAGS: articleTags,
    ALLOWED_ATTR: ['href', 'title', 'colspan', 'rowspan', 'start', 'open'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  })
}

export function BlogContent({ body, format = 'text' }: { body: string; format?: ArticleFormat }) {
  const html = useMemo(() => format === 'text' ? null : articleMarkup(body, format), [body, format])
  if (html === null) return <div className="blog-article__body">{body}</div>
  return <div className="blog-article__body blog-rich" dangerouslySetInnerHTML={{ __html: html }} />
}

export function BlogMedia({ postId, item }: { postId: string; item: BlogAttachment }) {
  const { t } = useTranslation()
  const image = item.contentType.startsWith('image/')
  const video = item.contentType.startsWith('video/')
  const host = useRef<HTMLElement>(null)
  const [load, setLoad] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ url?: string; message?: string }>({})

  useEffect(() => {
    if (load || !image || !host.current) return
    if (typeof IntersectionObserver === 'undefined') { setLoad(true); return }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) setLoad(true)
    }, { rootMargin: '200px' })
    observer.observe(host.current)
    return () => observer.disconnect()
  }, [image, load])

  useEffect(() => {
    if (!load) return
    const controller = new AbortController()
    let url: string | undefined
    setResult({})
    void blogApi.media(postId, item.id, controller.signal).then((file) => {
      if (controller.signal.aborted) return
      url = URL.createObjectURL(file)
      setResult({ url })
    }, (error) => {
      if (!controller.signal.aborted) setResult({ message: isApiError(error) && error.code === 'blog.file_missing' ? t(error.code) : errorMessage(error) })
    })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [load, attempt, postId, item.id, t])

  return <figure ref={host} className="blog-media">
    <figcaption>{item.name}</figcaption>
    {result.url && (image ? <img src={result.url} alt={item.name} /> : video ?
      <video controls playsInline preload="metadata" src={result.url} aria-label={item.name} /> :
      <audio controls preload="metadata" src={result.url} aria-label={item.name} />)}
    {load && !result.url && !result.message && <p role="status">{t('blog.loadingMedia')}</p>}
    {result.message && <div className="row-actions"><p role="alert" className="field__error">{result.message}</p><Button size="sm" onClick={() => setAttempt(attempt + 1)}>{t('common.retry')}</Button></div>}
    {!image && !load && <Button size="sm" onClick={() => setLoad(true)}>{t('blog.loadMedia')}</Button>}
  </figure>
}
