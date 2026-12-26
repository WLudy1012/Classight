import { createElement, isValidElement, useEffect, useState, type ReactNode } from 'react'
import { Card } from 'tdesign-react'
import { generatePath, Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { NotFoundPage } from '@/app/NotFound'
import { RequireAuth } from '@/features/auth/guards'
import { can, useAuth } from '@/features/auth/store'
import { DisplayPage } from '@/features/console/DisplayPage'
import { useNewYear } from '@/shared/newYear'
import { FestivalSky } from '@/shared/FestivalSky'
import { ProfilePage } from '@/features/console/ProfilePage'
import { SecurityPage } from '@/features/console/SecurityPage'
import { useActiveInView, useDocumentTitle } from '@/shared/hooks'
import { errorMessage } from '@/shared/i18n'
import { Badge, Button, Icon, Input, LinkButton, Skeleton, StateView } from '@/shared/ui'
import { usePluginStates } from '@/shared/plugins'
import { CENTER_PATH } from './paths'
import { type ClassCenterPlugin } from './registry'
import { useClassCenterPlugins } from './runtime'
import { Campus } from './Campus'
import './plugins'
import './class-center.css'

export { getClassCenterPlugins } from './registry'

export function LegacyPluginRoute({ path }: { path: string }) {
  const params = useParams()
  const location = useLocation()
  return <Navigate to={`${generatePath(`${CENTER_PATH}/${path}`, params)}${location.search}${location.hash}`} replace />
}

function readFavorites(key: string): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(saved) ? saved.filter(item => typeof item === 'string') : []
  } catch { return [] }
}

function Today({ en }: { en: boolean }) {
  const [date, setDate] = useState(() => new Date())
  useEffect(() => {
    const midnight = new Date(date)
    midnight.setHours(24, 0, 0, 0)
    const timer = window.setTimeout(() => setDate(new Date()), Math.max(100, midnight.getTime() - Date.now()))
    return () => window.clearTimeout(timer)
  }, [date])
  return <time className="center__date" dateTime={date.toISOString()}><Icon name="calendar" size={15} />
    {date.toLocaleDateString(en ? 'en' : 'zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })}
  </time>
}

function CenterIndex({ plugins }: { plugins: ClassCenterPlugin[] }) {
  const { t, i18n } = useTranslation()
  const en = i18n.language.startsWith('en')
  const user = useAuth((state) => state.user)
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const storageKey = 'classight.favoriteTools.' + user?.id
  const [favorites, setFavorites] = useState(() => readFavorites(storageKey))
  function toggleFavorite(id: string) {
    const next = favorites.includes(id) ? favorites.filter(item => item !== id) : [...favorites, id]
    setFavorites(next)
    try { localStorage.setItem(storageKey, JSON.stringify(next)) } catch { /* session only */ }
  }
  const term = search.trim().toLocaleLowerCase()
  const tools = plugins.filter((plugin) => plugin.category !== 'account')
  const visible = tools.filter((plugin) => !term || [plugin.id, t(plugin.label), t(plugin.description)].some((value) => value.toLocaleLowerCase().includes(term)))
    .sort((a, b) => Number(favorites.includes(b.id)) - Number(favorites.includes(a.id)))
  useDocumentTitle(en ? 'Workspace' : '班级工作台')
  const newYear = useNewYear()
  return (
    <div className="center page">
      <header className="center__heading">
        {newYear ? <FestivalSky compact /> : <Campus />}
        <div className="center__welcome">
          <Today en={en} />
          <h1 className="page__title">{t('center.title')}</h1>
          <p className="page__sub">{newYear
            ? en ? `Happy New Year, ${user?.displayName}!` : `${user?.displayName}，元旦快乐！`
            : en ? `Welcome back, ${user?.displayName ?? ''}.` : `${user?.displayName ?? ''}，欢迎回来。`}</p>
          <LinkButton to="/center/account" variant="secondary" size="sm" icon="user">{en ? 'Account settings' : '账户设置'}</LinkButton>
        </div>
      </header>
      <div className="center__today">
        {tools.map(({ id, Overview }) => Overview && <Overview key={id} />)}
      </div>
      <section className="center__tools" aria-labelledby="center-tools">
        <div className="center__toolbar">
          <h2 id="center-tools">{en ? 'Class tools' : '班级工具'}</h2>
          <Input type="search" aria-label={en ? 'Search tools' : '搜索工具'} placeholder={en ? 'Search tools' : '搜索工具'} value={search} onChange={(event) => setSearch(event.target.value)}
            onKeyDown={event => {
              if (!event.nativeEvent.isComposing && event.key === 'Enter' && term && visible[0]) navigate(CENTER_PATH + '/' + visible[0].path)
            }} />
        </div>
        <ul className="center__list">
          {visible.map(plugin => {
            const favorite = favorites.includes(plugin.id)
            const label = t(plugin.label)
            const action = favorite ? (en ? 'Unpin' : '取消置顶') : (en ? 'Pin' : '置顶')
            return <li key={plugin.id}>
              <Card className="center__tool-card" bodyClassName="center__tool-body">
                <Link to={CENTER_PATH + '/' + plugin.path} className="center__tool-link">
                  <span className="tool-mark" data-tool={plugin.id}><Icon name={plugin.icon} size={23} /></span>
                  <span className="center__tool-copy"><strong>{label}</strong><small>{t(plugin.description)}</small></span>
                </Link>
                <button type="button" className="center__favorite" aria-label={action + ' ' + label} aria-pressed={favorite}
                  title={action} onClick={() => toggleFavorite(plugin.id)}>
                  <Icon name="star" size={18} />
                </button>
              </Card>
            </li>
          })}
        </ul>
        {!visible.length && <StateView icon="search" title={term ? (en ? 'No matching tools' : '没有找到相关工具') : t('center.empty')} action={term ? <Button variant="secondary" onClick={() => setSearch('')}>{en ? 'Clear search' : '清除搜索'}</Button> : undefined} />}
      </section>
    </div>
  )
}

function AccountSettings({ plugins, children }: { plugins: ClassCenterPlugin[]; children: ReactNode }) {
  const { t, i18n } = useTranslation()
  const en = i18n.language.startsWith('en')
  const user = useAuth((state) => state.user)
  const location = useLocation()
  const tabs = useActiveInView<HTMLElement>('a.active', location.pathname + ':' + plugins.length)
  useDocumentTitle(en ? 'Account settings' : '账户设置')
  return (
    <div className="account-settings page">
      <header><h1 className="page__title">{en ? 'Account settings' : '账户设置'}</h1><p className="page__sub">{en ? 'Manage your profile, sign-in security, display preferences and permissions.' : '在同一处管理个人资料、登录安全、显示偏好和账户权限。'}</p></header>
      <div className="account-settings__identity">
        <div>{user?.roles.map((role) => <Badge key={role}>{role}</Badge>)}</div>
        <div><Icon name="user" size={16} /><span>@{user?.username}</span></div>
      </div>
      <nav ref={tabs} className="account-settings__tabs" aria-label={en ? 'Account settings' : '账户设置'}>
        <NavLink to="/center/account" end><Icon name="user" size={16} />{t('console.profile')}</NavLink>
        <NavLink to="/center/account/security"><Icon name="shield" size={16} />{t('console.security')}</NavLink>
        <NavLink to="/center/account/display"><Icon name="sliders" size={16} />{t('console.display')}</NavLink>
        {plugins.filter((plugin) => plugin.category === 'account').map((plugin) => <NavLink key={plugin.id} to={`${CENTER_PATH}/${plugin.path}`}><Icon name={plugin.icon} size={16} />{t(plugin.label)}</NavLink>)}
      </nav>
      <div className="account-settings__content">{children}</div>
    </div>
  )
}

export default function ClassCenter() {
  const { t } = useTranslation()
  const user = useAuth((state) => state.user)
  const states = usePluginStates()
  const discovered = useClassCenterPlugins()
  if (states.isPending || discovered.catalog.isPending) return <div className="page center__loading" aria-busy="true"><Skeleton w={280} h={36} /><Skeleton w="65%" h={20} /><Skeleton h={200} /></div>
  if (states.isError || discovered.catalog.isError) return <StateView icon="alert" title={t('common.error')} body={errorMessage(states.error ?? discovered.catalog.error)} action={<Button onClick={() => { void states.refetch(); void discovered.catalog.refetch() }}>{t('common.retry')}</Button>} />
  const plugins = discovered.plugins.filter((plugin) => states.data[plugin.id] && can(user, plugin.permission))
  const account = (children: ReactNode) => <AccountSettings plugins={plugins}>{children}</AccountSettings>
  return (
    <Routes>
      <Route index element={<CenterIndex key={user?.id} plugins={plugins} />} />
      <Route path="account" element={account(<ProfilePage embedded />)} />
      <Route path="account/security" element={account(<SecurityPage embedded />)} />
      <Route path="account/display" element={account(<DisplayPage />)} />
      {discovered.plugins.filter((plugin) => states.data[plugin.id]).flatMap((plugin) => plugin.routes.map((route) => {
        const content = isValidElement(route.element) ? route.element : createElement(route.element)
        return <Route key={`${plugin.id}:${route.path}`} path={route.path} element={<RequireAuth permission={plugin.permission}>{plugin.category === 'account' ? account(content) : content}</RequireAuth>} />
      }))}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}
