import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Card, Drawer, Layout, Menu } from 'tdesign-react'
import { can, useAuth } from '@/features/auth/store'
import { setLanguage } from '@/shared/i18n'
import { QuickJump } from '@/shared/QuickJump'
import { useMediaQuery } from '@/shared/hooks'
import { Avatar, Button, Icon, Input } from '@/shared/ui'
import { getAdminModules, type AdminModule } from './registry'
import './modules'
import './admin-shell.css'

const groups = ['overview', 'class', 'people', 'site'] as const
const pagePath = (module: AdminModule) => module.path ? '/admin/' + module.path : '/admin/'

export function AdminShell({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation()
  const en = i18n.language.startsWith('en')
  const user = useAuth(state => state.user)
  const logout = useAuth(state => state.logout)
  const location = useLocation()
  const mobile = useMediaQuery('(max-width: 900px)')
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const menuButton = useRef<HTMLButtonElement>(null)
  const modules = getAdminModules().filter(module => can(user, module.permission))
  const hasAccess = modules.some(module => module.group !== 'overview')
  const active = modules.find(module => pagePath(module).replace(/\/$/, '') === location.pathname.replace(/\/$/, ''))
  const term = search.trim().toLocaleLowerCase()
  const filtered = modules.filter(module => [module.id, t(module.label)].some(name => name.toLocaleLowerCase().includes(term)))
  useEffect(() => { setOpen(false); setSearch('') }, [location.key, mobile])
  const closeMenu = () => { setOpen(false); menuButton.current?.focus() }
  const navigation = <nav className="admin-navigation" aria-label={t('admin.title')}>
    <Input type="search" aria-label={en ? 'Find management page' : '查找管理功能'} placeholder={en ? 'Find a page' : '查找管理功能'} value={search} onChange={e => setSearch(e.target.value)} />
    <Menu width="100%" value={active?.id ?? ''}>
      {groups.map(group => {
        const items = filtered.filter(module => module.group === group).map(module =>
          <Menu.MenuItem key={module.id} value={module.id}>
            <NavLink to={pagePath(module)} end={!module.path}><Icon name={module.icon} size={18} />{t(module.label)}</NavLink>
          </Menu.MenuItem>)
        if (!items.length) return null
        return group === 'overview' ? items : <Menu.MenuGroup key={group} title={t('admin.nav.group_' + group)}>{items}</Menu.MenuGroup>
      })}
    </Menu>
    {!filtered.length && <p className="admin-navigation__empty">{en ? 'No matching pages' : '没有匹配的功能'}</p>}
  </nav>
  return <Layout className="admin-console">
    <a className="admin-skip" href={location.pathname + location.search + '#admin-main'}>{en ? 'Skip to content' : '跳到内容'}</a>
    <Layout.Header className={hasAccess && !mobile ? 'admin-topbar admin-topbar--sidebar' : 'admin-topbar'} height="var(--header-height)">
      <div className="admin-topbar__identity">
        {mobile && hasAccess && <Button ref={menuButton} variant="ghost" icon="menu" iconOnly aria-label={en ? 'Open navigation' : '打开导航'} aria-expanded={open} onClick={() => setOpen(true)} />}
        <a href="/admin/" className="admin-brand" aria-label={`Classight · ${t('admin.title')}`}><span className="admin-brand__mark" aria-hidden><Icon name="layers" size={21} /></span><strong>Classight</strong></a>
        <span className="admin-crumb">
          {t('admin.title')}
          {active && hasAccess && !mobile && <><Icon name="chevronRight" size={13} /><strong>{t(active.label)}</strong></>}
        </span>
      </div>
      <div className="admin-tools">
        {hasAccess && <QuickJump items={[
          ...modules.map(module => ({ to: pagePath(module), name: t(module.label), icon: module.icon, keywords: module.id + ' ' + t('admin.nav.group_' + module.group, { defaultValue: '' }) })),
          { to: '/center', name: t('center.title'), icon: 'home', document: true },
          { to: '/center/account', name: t('console.profile'), icon: 'user', document: true },
        ]} />}
        <a className="admin-workspace-link" aria-label={t('center.title')} href="/center"><Icon name="arrowLeft" size={16} /><span>{t('center.title')}</span></a>
        <Button className="admin-language" size="sm" variant="ghost" icon="globe" aria-label={en ? '切换中文' : 'Switch to English'} onClick={() => setLanguage(en ? 'zh' : 'en')}>{en ? '中文' : 'EN'}</Button>
        {user && <a className="admin-profile" href="/center/account" aria-label={user.displayName}><Avatar name={user.displayName} src={user.avatarUrl} size={28} /><span>{user.displayName}</span></a>}
        <Button size="sm" variant="ghost" icon="logout" iconOnly aria-label={en ? 'Sign out' : '退出登录'} onClick={async () => { try { await logout() } finally { window.location.replace('/') } }} />
      </div>
    </Layout.Header>
    <Layout className="admin-workarea" direction="horizontal">
      {!mobile && hasAccess && <Layout.Aside width="var(--nav-width)" className="admin-sidebar">{navigation}</Layout.Aside>}
      <main id="admin-main" className="admin-main" tabIndex={-1}>
        {active?.group === 'overview' ? children : <Card className="admin-page-card" bordered>{children}</Card>}
      </main>
    </Layout>
    {mobile && hasAccess && <Drawer className="admin-menu-drawer" visible={open} header={t('admin.title')} footer={false} size="min(296px, 88vw)" placement="left" destroyOnClose onClose={closeMenu}>{navigation}</Drawer>}
  </Layout>
}
