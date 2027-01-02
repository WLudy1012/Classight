import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth/store'
import { setLanguage } from '@/shared/i18n'
import { useClassName, useSite } from '@/shared/site'
import { FestivalSky } from '@/shared/FestivalSky'
import { useNewYear } from '@/shared/newYear'
import { Button, LinkButton } from '@/shared/ui'
import './page-shell.css'

/** Frame for the plain 2D pages (auth, class page). Brand left, language right. */
export function PageShell({ children, back }: { children: ReactNode; back?: boolean }) {
  const { t, i18n } = useTranslation()
  const site = useSite().data
  const name = useClassName(site)
  const { pathname, search, hash } = useLocation()
  const status = useAuth(s => s.status)
  const authPage = pathname === '/login' || pathname === '/register'
  const showLogin = status === 'anonymous' && !authPage && !(pathname === '/class' && site?.classInfoPublic === false)
  const newYear = useNewYear()
  const other = i18n.language === 'en' ? 'zh' : 'en'
  return (
    <div className="shell">
      {newYear && authPage && <FestivalSky still />}
      <header className="shell__bar">
        <Link to="/" className="shell__brand" aria-label={back ? t('home.back') : name}>
          <span className="classight-mark" aria-hidden="true" />
          <span className="shell__brand-name">{name}</span>
        </Link>
        <nav className="shell__links" aria-label={i18n.language === 'en' ? 'Site navigation' : '站点导航'}>
          {pathname !== '/about' && <LinkButton to="/about" variant="ghost" size="sm" icon="info" aria-label={t('about.title')} title={t('about.title')} className="shell__apps">{t('about.nav')}</LinkButton>}
          {pathname !== '/download' && <LinkButton to="/download" variant="ghost" size="sm" icon="download" aria-label={t('download.nav')} title={t('download.nav')} className="shell__apps">{t('download.nav')}</LinkButton>}
          {pathname !== '/class' && <LinkButton to="/class" variant="ghost" size="sm" icon="users" aria-label={t('info.title')} title={t('info.title')} className="shell__class">{t('info.title')}</LinkButton>}
          {status === 'authenticated' && <LinkButton to="/center" variant="ghost" size="sm" icon="grid" aria-label={t('center.title')} title={t('center.title')} className="shell__center">{t('center.title')}</LinkButton>}
          {showLogin && <LinkButton to="/login" state={{ from: pathname + search + hash }} variant="ghost" size="sm" icon="user" aria-label={t('home.login')} title={t('home.login')} className="shell__center">{t('home.login')}</LinkButton>}
          <Button variant="ghost" size="sm" icon="globe" aria-label={other === 'en' ? 'Switch to English' : '切换中文'} onClick={() => setLanguage(other)}>
            {other === 'en' ? 'EN' : '中文'}
          </Button>
        </nav>
      </header>
      {children}
    </div>
  )
}
