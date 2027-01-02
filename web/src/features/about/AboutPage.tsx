import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useAuth } from '@/features/auth/store'
import { get } from '@/shared/api/client'
import { useTranslation } from 'react-i18next'
import { PageShell } from '@/app/PageShell'
import { useDocumentTitle } from '@/shared/hooks'
import { useSetupStatus } from '@/shared/setupStatus'
import { Button, Icon, Spinner } from '@/shared/ui'
import './about.css'

const developer = { name: '若笛', github: 'WLudy1012' }
const repo = developer.github + '/Classight'
const url = 'https://github.com/' + repo
interface Contributor { name: string; username?: string | null; amount: number }

function Contributions() {
  const { t } = useTranslation()
  const { status, user } = useAuth()
  const query = useQuery({
    queryKey: ['site', 'contributors', status, user?.id],
    queryFn: ({ signal }) => get<Contributor[]>('/site/contributors', undefined, signal),
    enabled: status !== 'booting',
    gcTime: 0, retry: false, refetchOnWindowFocus: true,
  })
  if (query.isPending) return <Spinner />
  if (query.isError) return <p role="alert">{t('common.error')} <Button size="sm" onClick={() => void query.refetch()}>{t('common.retry')}</Button></p>
  if (!query.data.length) return <p className="about-thanks">{t('about.empty')}</p>
  const total = query.data.reduce((sum, entry) => sum + Math.round(entry.amount * 100), 0) / 100
  return <>
    <dl className="about-rows about-funds">
      {query.data.map(({ name, username, amount }, index) => <div key={index}>
        <dt>
          <span className="about-initial" aria-hidden="true">{name[0]}</span>
          <span>{name}{username && <small>@{username}</small>}</span>
        </dt>
        <dd>{amount} {t('about.currency')}</dd>
      </div>)}
      <div><dt>{t('about.total')}</dt><dd>{total} {t('about.currency')}</dd></div>
    </dl>
    <p className="about-thanks">{t('about.thanks')}</p>
    {status === 'anonymous' && query.data.some(item => !item.username) &&
      <Link className="about-signin" to="/login" state={{ from: '/about' }}>{t('about.login')}<Icon name="arrowRight" size={16} /></Link>}
  </>
}

function PaperPlane() {
  return <svg className="about-plane" viewBox="0 0 360 220" fill="none" aria-hidden="true">
    <path d="M5 190C85 205 145 154 105 137S74 211 191 125" stroke="currentColor" opacity=".55" strokeWidth="2" strokeDasharray="5 7" strokeLinecap="round" />
    <g transform="rotate(6 221 110)">
      <path d="M134 101 302 29 200 123Z" fill="var(--plane-light)" />
      <path d="M200 123 302 29 191 168Z" fill="var(--plane-shadow)" />
      <path d="M191 168 210 116 237 128Z" fill="var(--plane-middle)" />
      <path d="M210 116 302 29 267 158Z" fill="currentColor" />
      <path d="M134 101 302 29 200 123Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </g>
    <g stroke="currentColor" strokeLinecap="round" strokeWidth="2.5">
      <path d="m144 55 13-6m-3 14 23-10M267 188l16-12" opacity=".45" />
      <path d="M76 98h14m-7-7v14M308 131h12m-6-6v12M221 30h8m-4-4v8" />
    </g>
    <g fill="currentColor"><circle cx="139" cy="176" r="3" /><circle cx="314" cy="87" r="2.5" /></g>
  </svg>
}

export default function AboutPage() {
  const { t } = useTranslation()
  const version = useSetupStatus().data?.version
  useDocumentTitle(t('about.title'))
  return <PageShell back>
    <main className="about-page">
      <div className="about-sheet">
        <header className="about-intro">
          <PaperPlane />
          <h1>{t('about.title')}</h1>
          <p>{t('about.intro')}</p>
        </header>
        <div className="about-columns">
          <section aria-labelledby="about-project">
            <h2 id="about-project">{t('about.project')}</h2>
            <dl className="about-rows">
              {version && <div><dt>{t('about.version')}</dt><dd>v{version.replace(/^v/i, '')}</dd></div>}
              <div>
                <dt>{t('about.developer')}</dt>
                <dd><a href={'https://github.com/' + developer.github} target="_blank" rel="noopener noreferrer">
                  {developer.name} <span>@{developer.github}</span><Icon name="externalLink" size={16} />
                </a></dd>
              </div>
              <div>
                <dt>{t('about.repository')}</dt>
                <dd><a href={url} target="_blank" rel="noopener noreferrer">{repo}<Icon name="externalLink" size={16} /></a></dd>
              </div>
              <div>
                <dt>{t('about.license')}</dt>
                <dd><a href={url + '/blob/main/LICENSE'} target="_blank" rel="noopener noreferrer">AGPL-3.0-only<Icon name="externalLink" size={16} /></a></dd>
              </div>
            </dl>
          </section>
          <section aria-labelledby="about-contributors">
            <h2 id="about-contributors">{t('about.contributors')}</h2>
            <Contributions />
          </section>
        </div>
      </div>
    </main>
  </PageShell>
}
