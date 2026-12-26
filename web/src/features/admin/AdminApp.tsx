import { Suspense, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Route, Routes, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth/store'
import { setupApi } from '@/shared/api'
import { Spinner, ToastHost } from '@/shared/ui'
import AdminLayout from './AdminLayout'
import { AdminShell } from './AdminShell'

export function AdminApp() {
  const { t } = useTranslation()
  const { status, user } = useAuth()
  const location = useLocation()
  const setup = useQuery({ queryKey: ['setup', 'status'], queryFn: setupApi.status, staleTime: 30_000, retry: false, refetchOnWindowFocus: false })
  const path = location.pathname + location.search + location.hash
  const needsSetup = setup.data && (setup.data.state !== 'ready' || (!setup.data.setupCompleted && user?.permissions.includes('system.manage')))
  const checking = status === 'booting' || setup.isPending
  const destination = checking ? null : needsSetup ? '/setup' : status === 'anonymous' ? '/login?returnTo=' + encodeURIComponent(path) : null
  useEffect(() => { if (destination) window.location.replace(destination) }, [destination])
  if (checking || destination) return <div className="admin-loading"><Spinner label={t('common.loading')} /></div>
  return <>
    <Routes>
      <Route path="/admin/*" element={<AdminShell><Suspense fallback={<Spinner label={t('common.loading')} />}><AdminLayout /></Suspense></AdminShell>} />
    </Routes>
    <ToastHost />
  </>
}
