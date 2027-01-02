import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { can, useAuth } from '@/features/auth/store'
import { useClassCenterPlugins } from '@/features/class-center/runtime'
import '@/features/class-center/plugins'
import { canAccessAdmin } from '@/shared/admin-access'
import { useMediaQuery } from '@/shared/hooks'
import { setLanguage } from '@/shared/i18n'
import { usePluginStates } from '@/shared/plugins'
import { useClassName, useSite } from '@/shared/site'
import { QuickJump, type JumpDestination } from '@/shared/QuickJump'
import { Avatar, Button, Icon } from '@/shared/ui'
import { authApi } from '@/shared/api'
import './workspace.css'

export default function WorkspaceShell({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation()
  const en = i18n.language.startsWith('en')
  const text = (zh: string, english: string) => en ? english : zh
  const user = useAuth((state) => state.user)
  const logout = useAuth((state) => state.logout)
  const site = useSite()
  const name = useClassName(site.data)
  const states = usePluginStates()
  const discovered = useClassCenterPlugins()
  const location = useLocation()
  const navigate = useNavigate()
  const mobile = useMediaQuery('(max-width: 900px)')
  const [open, setOpen] = useState(false)
  const side = useRef<HTMLElement>(null)
  const menu = useRef<HTMLButtonElement>(null)
  const availablePlugins = discovered.plugins.filter((item) => states.data?.[item.id] && can(user, item.permission))
  const plugins = availablePlugins.filter((item) => item.category !== 'account')
  const activePlugin = availablePlugins.find(item => location.pathname === '/center/' + item.path || location.pathname.startsWith('/center/' + item.path + '/'))
  const title = location.pathname === '/center/space' ? text('个人空间', 'Personal space')
    : location.pathname === '/center/feedback' ? t('feedback.title')
    : location.pathname.startsWith('/center/account') || activePlugin?.category === 'account'
      ? text('账户设置', 'Account settings')
      : activePlugin ? t(activePlugin.label) : text('概览', 'Overview')

  useEffect(() => { setOpen(false) }, [location.key, mobile])
  useEffect(() => {
    if (!discovered.catalog.data || !user) return
    let current = true
    const refreshPermissions = () => void authApi.me().then((fresh) => {
      if (current && useAuth.getState().user?.id === fresh.id) useAuth.getState().setUser(fresh)
    }).catch(() => {})
    refreshPermissions()
    const retry = window.setTimeout(refreshPermissions, 1_500)
    return () => { current = false; window.clearTimeout(retry) }
  }, [discovered.catalog.data, user?.id])
  useEffect(() => {
    if (!mobile || !open) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const elements = () => [...side.current!.querySelectorAll<HTMLElement>('a, button, input')].filter((item) => !item.hasAttribute('disabled'))
    elements()[0]?.focus()
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); menu.current?.focus() }
      if (event.key !== 'Tab') return
      const items = elements()
      const first = items[0]
      const last = items.at(-1)
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    document.addEventListener('keydown', keydown)
    return () => { document.body.style.overflow = previous; document.removeEventListener('keydown', keydown) }
  }, [mobile, open])

  if (!user) return null
  const destinations: JumpDestination[] = [
    { to: '/center', name: t('center.title'), icon: 'home' },
    ...plugins.map(item => ({ to: '/center/' + item.path, name: t(item.label), keywords: item.id + ' ' + t(item.description), icon: item.icon })),
    { to: '/center/space', name: text('个人空间', 'Personal space'), icon: 'user' },
    { to: '/spaces', name: t('spaces.title'), icon: 'users' },
    { to: '/class', name: t('console.classInfo'), icon: 'layers' },
    { to: '/center/feedback', name: t('feedback.title'), icon: 'chat' },
    { to: '/about', name: t('about.title'), icon: 'info', keywords: 'GitHub AGPL 贡献者 contributors' },
    { to: '/center/account', name: text('账户设置', 'Account settings'), icon: 'user' },
    { to: '/center/account/security', name: t('console.security'), icon: 'shield' },
    { to: '/center/account/display', name: t('console.display'), icon: 'sliders' },
    ...availablePlugins.filter(item => item.category === 'account').map(item => ({ to: '/center/' + item.path, name: t(item.label), icon: item.icon })),
  ]
  if (canAccessAdmin(user)) destinations.push({ to: '/admin/', name: t('admin.title'), icon: 'sliders', document: true })
  return <div className="workspace">
    <a href="#workspace-main" className="workspace__skip">{text('跳到内容', 'Skip to content')}</a>
    {mobile && open && <button className="workspace__veil" tabIndex={-1} aria-label={text('关闭导航', 'Close navigation')} onClick={() => { setOpen(false); menu.current?.focus() }} />}
    <aside ref={side} id="workspace-navigation" className="workspace__side" data-open={open} inert={mobile && !open} role={mobile && open ? 'dialog' : undefined} aria-modal={mobile && open || undefined} aria-label={text('工作台导航', 'Workspace navigation')}>
      <div className="workspace__brand-row"><Link to="/center" className="workspace__brand"><span className="classight-mark" aria-hidden="true" /><span>{name}</span></Link>{mobile && <Button variant="ghost" size="sm" icon="close" iconOnly aria-label={text('关闭导航', 'Close navigation')} onClick={() => { setOpen(false); menu.current?.focus() }} />}</div>
      <nav className="workspace__nav" aria-label={text('班级工作台', 'Class workspace')}>
          <NavLink to="/center" end><Icon name="home" /><span>{text('工作台概览', 'Overview')}</span></NavLink>
          <NavLink to="/center/space"><Icon name="user" /><span>{text('个人空间', 'Personal space')}</span></NavLink>
          <div className="workspace__group">{text('班级应用', 'Class apps')}</div>
          {plugins.map((item) => <NavLink key={item.id} to={`/center/${item.path}`}><Icon name={item.icon} /><span>{t(item.label)}</span></NavLink>)}
          {states.isPending && <span className="workspace__nav-note">{text('正在加载应用…', 'Loading apps…')}</span>}
          {states.isError && <button className="workspace__nav-retry" onClick={() => void states.refetch()}><Icon name="refresh" /><span>{text('重新加载应用', 'Reload apps')}</span></button>}
          {!states.isPending && !states.isError && !plugins.length && <span className="workspace__nav-note">{text('暂无启用的应用', 'No apps enabled')}</span>}
          <div className="workspace__group">{text('班级', 'Class')}</div>
          <Link to="/class"><Icon name="users" /><span>{t('console.classInfo')}</span><Icon name="externalLink" size={13} /></Link>
          <NavLink to="/center/feedback"><Icon name="chat" /><span>{t('feedback.title')}</span></NavLink>
          <Link to="/about"><Icon name="info" /><span>{t('about.title')}</span><Icon name="externalLink" size={13} /></Link>
          {canAccessAdmin(user) && <a href="/admin/"><Icon name="sliders" /><span>{text('管理后台', 'Administration')}</span><Icon name="externalLink" size={14} /></a>}
      </nav>
      <div className="workspace__side-bottom"><NavLink to="/center/account" className={location.pathname === '/center/identity' ? 'active' : undefined}><Avatar name={user.displayName} src={user.avatarUrl} size={32} /><span><strong>{user.displayName}</strong><small>{text('账户设置', 'Account settings')}</small></span><Icon name="chevronRight" size={15} /></NavLink><Link to="/"><Icon name="arrowLeft" /><span>{text('返回网站首页', 'Website home')}</span></Link></div>
    </aside>
    <div className="workspace__body" inert={mobile && open}>
      <header className="workspace__header"><div className="workspace__context"><Button ref={menu} className="workspace__menu" variant="ghost" iconOnly icon="menu" aria-label={text('打开导航', 'Open navigation')} aria-expanded={open} aria-controls="workspace-navigation" onClick={() => setOpen(true)} /><span>{text('工作台', 'Workspace')}</span><Icon name="chevronRight" size={13} /><strong>{title}</strong></div><div className="workspace__utilities">
        <QuickJump items={destinations} />
        <Button className="workspace__language" variant="ghost" size="sm" icon="globe" aria-label={en ? '切换中文' : 'Switch to English'} onClick={() => setLanguage(en ? 'zh' : 'en')}>{en ? '中文' : 'EN'}</Button>
        <Button className="workspace__logout" variant="ghost" size="sm" icon="logout" aria-label={text('退出', 'Sign out')} title={text('退出', 'Sign out')}
          onClick={async () => { try { await logout() } finally { navigate('/', { replace: true }) } }}>{text('退出', 'Sign out')}</Button>
      </div></header>
      <main id="workspace-main" className="workspace__main" tabIndex={-1}>{children}</main>
    </div>
  </div>
}
