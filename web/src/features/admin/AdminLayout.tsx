import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { can, useAuth } from '@/features/auth/store'
import { useDocumentTitle } from '@/shared/hooks'
import { StateView } from '@/shared/ui'
import { getAdminModules } from './registry'
import './modules'
import './admin.css'

function LegacyDirectory({ view }: { view: 'accounts' | 'roster' }) {
  const location = useLocation()
  const params = new URLSearchParams(location.search)
  params.set('view', view)
  return <Navigate replace to={'/admin/people?' + params + location.hash} />
}

export default function AdminLayout() {
  const { t } = useTranslation()
  const user = useAuth((state) => state.user)
  const location = useLocation()
  const modules = getAdminModules()
  const page = modules.find(module => module.path === location.pathname.replace(/^\/admin\/?/, '').replace(/\/$/, '') && can(user, module.permission))
  useDocumentTitle(page ? t(page.label) + ' · ' + t('admin.title') : t('admin.title'))
  const denied = <StateView icon="shield" title={t('auth.forbidden')} body={t('auth.forbiddenBody')} action={<a href="/center">{t('center.title')}</a>} />
  if (!modules.some((module) => module.group !== 'overview' && can(user, module.permission))) return denied
  return (
    <Routes>
      {modules.map((module) => (
        <Route
          key={module.id}
          path={module.path || undefined}
          index={module.path === ''}
          element={can(user, module.permission) ? <module.element /> : denied}
        />
      ))}
      <Route path="users" element={<LegacyDirectory view="accounts" />} />
      <Route path="members" element={<LegacyDirectory view="roster" />} />
      <Route path="*" element={<StateView icon="search" title={t('notFound.title')} body={t('notFound.body')} action={<Link to="/admin/">{t('admin.nav.dashboard')}</Link>} />} />
    </Routes>
  )
}
