import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Spinner, StateView } from '@/shared/ui'
import { PptxSlides, isPdfBuffer } from './CoursewarePreview'
import './preview.css'

type DisplayError = Error & { status?: number }
const isTransient = (error: unknown) => {
  const status = (error as DisplayError | null)?.status
  return status === undefined || status === 429 || status >= 500
}

export default function DisplayPage() {
  const { hash } = useLocation()
  const { t } = useTranslation()
  const params = new URLSearchParams(hash.slice(1))
  const url = params.get('url') ?? ''
  const mode = params.get('mode')
  const prefix = /^\/api\/v1\/speech\/preview\/[\w-]+\.[\w-]+\//
  const resource = url.replace(prefix, '')
  const valid = prefix.test(url) && (mode === 'web'
    ? /^site\/[\w.% -]+$/.test(resource)
    : (mode === 'pdf' || mode === 'pptx') && resource === 'file')
  const statusUrl = valid ? prefix.exec(url)![0] + 'status' : ''
  const display = useQuery({
    queryKey: ['speech', 'display', statusUrl],
    queryFn: async ({ signal }) => {
      const response = await fetch(statusUrl, { signal, cache: 'no-store' })
      if (!response.ok) { const error = new Error(String(response.status)) as DisplayError; error.status = response.status; throw error }
      return true
    },
    enabled: valid,
    retry: (count, error) => count < 2 && isTransient(error),
    refetchInterval: (query) => isTransient(query.state.error) || !query.state.error ? 3000 : false,
    refetchIntervalInBackground: true,
  })

  // A display link issued while a PPTX was still converting says mode=pptx, but the same /file URL starts
  // serving the converted PDF once conversion finishes. Sniff the actual bytes so a reload keeps working:
  // PDF → native viewer, PPTX → client renderer.
  const [pptxSource, setPptxSource] = useState<{ kind: 'pdf' } | { kind: 'pptx'; url: string } | { kind: 'error' } | null>(null)
  useEffect(() => {
    if (mode !== 'pptx' || !display.isSuccess) { setPptxSource(null); return }
    let cancelled = false
    let objectUrl: string | undefined
    void (async () => {
      try {
        const response = await fetch(url, { cache: 'no-store' })
        if (!response.ok) throw new Error(String(response.status))
        const buffer = await response.arrayBuffer()
        if (cancelled) return
        if (isPdfBuffer(buffer)) setPptxSource({ kind: 'pdf' })
        else {
          objectUrl = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }))
          setPptxSource({ kind: 'pptx', url: objectUrl })
        }
      } catch {
        if (!cancelled) setPptxSource({ kind: 'error' })
      }
    })()
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [mode, url, display.isSuccess])

  if (!valid) return <StateView icon="alert" title={t('queue.display.ended')} />
  if (display.isError) {
    if (isTransient(display.error)) return <div className="pv__center"><Spinner label={t('queue.display.reconnecting')} /><span>{t('queue.display.reconnecting')}</span></div>
    return <StateView icon="alert" title={t('queue.display.ended')} />
  }
  if (!display.isSuccess) return <div className="pv__center"><Spinner label={t('preview.loading')} /></div>
  const frame = mode === 'web'
    ? <iframe className="pv__frame" title={t('queue.display.title')} src={url} sandbox="allow-scripts" referrerPolicy="no-referrer" />
    : mode === 'pdf'
      ? <iframe className="pv__frame" title={t('queue.display.title')} src={url} referrerPolicy="no-referrer" />
      : pptxSource === null
        ? <div className="pv__center"><Spinner label={t('preview.loading')} /></div>
        : pptxSource.kind === 'pptx'
          ? <PptxSlides url={pptxSource.url} fallbackName={t('queue.display.title')} />
          : pptxSource.kind === 'pdf'
            ? <iframe className="pv__frame" title={t('queue.display.title')} src={url} referrerPolicy="no-referrer" />
            : <StateView icon="alert" title={t('preview.failed')} body={t('preview.failedBody')} />
  return (
    <main className="meeting-display">
      <h1>{t('queue.display.title')}</h1>
      {frame}
    </main>
  )
}
