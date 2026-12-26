import { cleanup, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import SpacesPage from './SpacesPage'
import { spaceApi, spacePath } from './api'
import { useAuth } from '@/features/auth/store'
import { api, authApi } from '@/shared/api'
import { mockTransport } from '@/shared/api/mock/transport'
import { resetDb } from '@/shared/api/mock/db'
import { initI18n, setLanguage } from '@/shared/i18n'

function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter><SpacesPage /></MemoryRouter></QueryClientProvider>)
}

beforeEach(() => {
  localStorage.clear()
  resetDb()
  initI18n()
  setLanguage('zh')
  api.setTransport(mockTransport(0))
  api.setAccessToken(null)
  api.setRefresher(async () => null, () => {})
})
afterEach(cleanup)

describe('class spaces directory', () => {
  it('lists published spaces and links to the shared page', async () => {
    const result = await authApi.login({ account: 'student', password: 'Student123!' })
    api.setAccessToken(result.accessToken)
    useAuth.setState({ status: 'authenticated', user: result.user })
    await spaceApi.save({ mode: 'template', template: 'poster', title: '我的主页', intro: '欢迎来访', html: null, destination: null, isPublic: true, version: 0 })
    open()
    const link = await screen.findByRole('link', { name: /我的主页/ })
    expect(link).toHaveAttribute('href', spacePath(result.user.username))
    expect(screen.getByText('欢迎来访')).toBeInTheDocument()
  })

  it('explains the empty directory instead of rendering a blank page', async () => {
    const result = await authApi.login({ account: 'student', password: 'Student123!' })
    api.setAccessToken(result.accessToken)
    useAuth.setState({ status: 'authenticated', user: result.user })
    open()
    expect(await screen.findByText('还没有同学公开自己的空间')).toBeInTheDocument()
  })
})
