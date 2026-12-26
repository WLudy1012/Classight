import '@fontsource-variable/geist/index.css'
import '@fontsource/noto-sans-sc/400.css'
import '@fontsource/noto-sans-sc/600.css'
import 'tdesign-react/es/style/index.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/new-year.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import { configureApi, isApiError } from '@/shared/api'
import { initI18n } from '@/shared/i18n'
import { SiteTheme } from '@/shared/newYear'
import { useAuth } from '@/features/auth/store'
import type { ComponentType } from 'react'
import { ConfigProvider } from 'tdesign-react'
import en from 'tdesign-react/es/locale/en_US'
import zh from 'tdesign-react/es/locale/zh_CN'
import { useTranslation } from 'react-i18next'

function LocalizedApp({ App }: { App: ComponentType }) {
  const { i18n } = useTranslation()
  return <ConfigProvider globalConfig={i18n.language.startsWith('en') ? en : zh}><App /></ConfigProvider>
}

export function mountApp(App: ComponentType) {
  configureApi()
  initI18n()

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: (count, err) => !(isApiError(err) && err.status < 500) && count < 2,
        refetchOnWindowFocus: false,
      },
    },
  })

  useAuth.subscribe((next, previous) => {
    if (previous.user && previous.user.id !== next.user?.id) queryClient.clear()
  })
  void useAuth.getState().boot()

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <SiteTheme><LocalizedApp App={App} /></SiteTheme>
        </BrowserRouter>
      </QueryClientProvider>
    </StrictMode>,
  )
}
