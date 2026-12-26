import { cleanup, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PersonalSpacePage from './PersonalSpacePage'
import { spaceApi } from './api'
import { useAuth } from '@/features/auth/store'
import { api, authApi } from '@/shared/api'
import { mockTransport } from '@/shared/api/mock/transport'
import { resetDb } from '@/shared/api/mock/db'
import { initI18n, setLanguage } from '@/shared/i18n'

const replace = vi.fn()
let originalLocation: Location

function open(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/spaces/:id" element={<PersonalSpacePage />} /></Routes>
  </MemoryRouter></QueryClientProvider>)
}

beforeEach(() => {
  localStorage.clear()
  resetDb()
  initI18n()
  setLanguage('zh')
  api.setTransport(mockTransport(0))
  api.setAccessToken(null)
  api.setRefresher(async () => null, () => {})
  originalLocation = window.location
  Object.defineProperty(window, 'location', { configurable: true, value: { ...originalLocation, replace } })
})
afterEach(() => {
  cleanup()
  Object.defineProperty(window, 'location', { configurable: true, value: originalLocation })
  replace.mockReset()
})

describe('personal space page', () => {
  it('redirects a link-mode space straight to the external homepage', async () => {
    const result = await authApi.login({ account: 'student', password: 'Student123!' })
    api.setAccessToken(result.accessToken)
    useAuth.setState({ status: 'authenticated', user: result.user })
    await spaceApi.save({ mode: 'link', template: 'notebook', title: '我的主页', intro: '', html: null, destination: 'https://example.com/me', isPublic: true, version: 0 })

    open(`/spaces/${result.user.username}`)

    expect(await screen.findByText('正在前往外部主页…')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /如果没有自动跳转/ })).toHaveAttribute('href', 'https://example.com/me')
    expect(replace).toHaveBeenCalledWith('https://example.com/me')
  })

  it('keeps rendering template spaces instead of redirecting', async () => {
    const result = await authApi.login({ account: 'student', password: 'Student123!' })
    api.setAccessToken(result.accessToken)
    useAuth.setState({ status: 'authenticated', user: result.user })
    await spaceApi.save({ mode: 'template', template: 'notebook', title: '便签页', intro: '欢迎', html: null, destination: null, isPublic: true, version: 0 })

    open(`/spaces/${result.user.username}`)

    expect(await screen.findByRole('heading', { name: '便签页' })).toBeInTheDocument()
    expect(screen.queryByText('正在前往外部主页…')).not.toBeInTheDocument()
    expect(replace).not.toHaveBeenCalled()
  })
})
