import { useQuery } from '@tanstack/react-query'
import { useDocumentTitle } from '@/shared/hooks'
import { CopyButton } from '@/shared/CopyButton'
import { Button } from '@/shared/ui'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { PageShell } from '@/app/PageShell'
import './download.css'

/** Client artifacts are served anonymously by DownloadEndpoints from data/downloads (URLs are versioned). */
const ANDROID = {
  href: '/downloads/Classight-1.0.0.apk',
  sha256: 'AB1197E5CFFD5F46E46AEA6700F7475BA98C5917FB9426E1AB7CF5DF5B557973',
}
const WINDOWS = {
  href: '/downloads/Classight-1.0.0-x64.msi',
  sha256: 'F28E64D608C1E445B4776056EF3742803E16C09651D7EDD9C776AF7597263CF8',
}

function PhoneIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="6.5" y="2.5" width="11" height="19" rx="2.6" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <path d="M10.4 18.4h3.2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  )
}

function MonitorIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="4" width="18" height="12.5" rx="2.2" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <path d="M8 20.5h8M12 16.5v4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  )
}

function DownloadIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 4v11m0 0 4-4m-4 4-4-4M5 19.5h14" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function usePackage(href: string) {
  return useQuery({
    queryKey: ['client-download', href],
    queryFn: async ({ signal }) => {
      const res = await fetch(href, { method: 'HEAD', signal, credentials: 'omit' })
      if (res.status === 405) return true
      if (res.status === 404 || res.status === 410 || res.headers.get('content-type')?.includes('text/html')) return false
      if (!res.ok) throw new Error(String(res.status))
      return true
    },
    retry: false, staleTime: 30_000,
  })
}

function PackageCard({ platform, check }: { platform: 'android' | 'windows'; check: ReturnType<typeof usePackage> }) {
  const { t, i18n } = useTranslation()
  const en = i18n.language.startsWith('en')
  const isAndroid = platform === 'android'
  const client = isAndroid ? ANDROID : WINDOWS
  const key = 'download.' + platform + '.'
  const bullets = t(key + 'bullets', { returnObjects: true }) as unknown as string[]
  return <article className={'dl-card dl-card--' + platform}>
    <div className="dl-card__top">
      <span className="dl-card__icon">{isAndroid ? <PhoneIcon /> : <MonitorIcon />}</span>
      <span className="dl-card__badge">{t(key + 'badge')}</span>
    </div>
    <h2 className="dl-card__title">{t(key + 'title')}</h2>
    <p className="dl-card__desc">{t(key + 'desc')}</p>
    {check.isPending ? <Button loading disabled>{t('common.loading')}</Button> : check.isError || !check.data ?
      <div className="dl-card__missing" role="status">
        <span>{check.isError ? en ? 'Could not check availability' : '暂时无法检查安装包' : en ? 'Package unavailable' : '本站暂未提供安装包'}</span>
        <Button size="sm" variant="ghost" icon="refresh" loading={check.isFetching} onClick={() => void check.refetch()}>{t('common.retry')}</Button>
      </div>
      : <>
        <div className="dl-card__meta">{t(key + 'meta')}</div>
        <a className="dl-btn" href={client.href} download><DownloadIcon />{t(key + 'button')}</a>
        <ul className="dl-card__list">
          {Array.isArray(bullets) && bullets.map(item => <li key={item}>{item}</li>)}
        </ul>
        <div className="dl-hash">
          <div className="dl-hash__label"><span>{t(key + 'shaLabel')}</span>
            <CopyButton iconOnly value={client.sha256} label={t('common.copy') + ' ' + (isAndroid ? 'Android' : 'Windows') + ' SHA-256'} />
          </div>
          <code>{client.sha256}</code>
        </div>
        {!isAndroid && <p className="dl-card__note">{t('download.windows.note')}</p>}
      </>}
  </article>
}

export default function DownloadPage() {
  const { t } = useTranslation()
  useDocumentTitle(t('download.title') + ' · Classight')
  const chips = t('download.chips', { returnObjects: true }) as unknown as string[]
  const notes = t('download.notes', { returnObjects: true }) as unknown as string[]
  const android = usePackage(ANDROID.href)
  const windows = usePackage(WINDOWS.href)
  const available = android.data || windows.data

  return (
    <PageShell back>
      <main className="dl">
        <header className="dl__hero">
          <span className="dl__eyebrow">{t('download.eyebrow')}</span>
          <h1 className="dl__title">{t('download.title')}</h1>
          <p className="dl__lead">{t('download.lead')}</p>
          <div className="dl__chips">
            {Array.isArray(chips) && chips.map((chip) => <span key={chip} className="dl__chip">{chip}</span>)}
          </div>
        </header>

        <div className="dl__grid">
          <PackageCard platform="android" check={android} />
          <PackageCard platform="windows" check={windows} />
        </div>

        {available && <section className="dl__panel">
          <div className="dl__panel-head">
            <h2>{t('download.verifyTitle')}</h2>
            <span className="dl__panel-tag">SHA-256</span>
          </div>
          <p>{t('download.verifyHint')}</p>
          <pre className="dl__code"><code>certutil -hashfile {(windows.data ? WINDOWS : ANDROID).href.split('/').at(-1)} SHA256</code></pre>
        </section>}

        <section className="dl__notes">
          {available && <><h2>{t('download.notesTitle')}</h2>
          <ul>
            {Array.isArray(notes) && notes.map((note) => <li key={note}>{note}</li>)}
          </ul></>}
          <p className="dl__foot">
            <Link to="/">{t('download.webVersion')}</Link>
          </p>
        </section>
      </main>
    </PageShell>
  )
}
