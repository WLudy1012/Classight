import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ClassCenter from './ClassCenter'
import { useAuth } from '@/features/auth/store'
import { readQualityPreference, saveQualityPreference } from '@/features/home/quality'
import { initI18n, setLanguage } from '@/shared/i18n'

const states = vi.hoisted(() => ({
  data: { meetings: true, timetable: true, 'member-identity': true } as Record<string, boolean>,
  isPending: false,
  isError: false,
  error: null as Error | null,
  refetch: vi.fn(),
}))
vi.mock('@/shared/plugins', () => ({
  usePluginStates: () => states,
  usePluginCatalog: () => ({
    data: Object.keys(states.data).map(id => ({ id, name: id, description: '', version: '1.0.0' })),
    isPending: false, isError: false, refetch: vi.fn(),
  }),
}))
vi.mock('@/features/member-identity/permissions', () => ({ useMemberPermissions: () => ({ data: { permissions: ['speech.participate'] }, isPending: false, isError: false }) }))
vi.mock('@/shared/plugin-client', async () => {
  const { default: MemberIdentityPage } = await import('@/features/member-identity/MemberIdentityPage')
  return { pluginComponent: (id: string, entry: string) => id === 'member-identity' && entry === 'Page' ? MemberIdentityPage : () => null }
})

function open(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><Routes><Route path="/center/*" element={<ClassCenter />} /></Routes></MemoryRouter></QueryClientProvider>)
}

beforeEach(() => {
  initI18n()
  setLanguage('zh')
  saveQualityPreference('student')
  useAuth.setState({ status: 'authenticated', user: { id: 'student', username: 'student', displayName: '同学', bio: '', roles: ['Member'], permissions: ['speech.participate'], createdAt: '2026-01-01', version: 1 } })
  states.data = { meetings: true, timetable: true, 'member-identity': true }
  states.isPending = false
  states.isError = false
  states.error = null
  states.refetch.mockClear()
})
afterEach(cleanup)

describe('unified workspace', () => {
  it('keeps account extensions out of class tools and supports searching available tools', () => {
    open('/center')
    expect(screen.getByRole('link', { name: /课程表/ })).toHaveAttribute('href', '/center/timetable')
    expect(screen.queryByRole('link', { name: /成员权限/ })).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox', { name: '搜索工具' }), { target: { value: '课程' } })
    expect(screen.getByRole('link', { name: /课程表/ })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /班会课件/ })).not.toBeInTheDocument()
  })

  it('exposes enabled account plugins beside profile and security without duplicate page headings', () => {
    open('/center/account')
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('link', { name: /资料/ })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: /成员权限/ })).toHaveAttribute('href', '/center/identity')
  })

  it('keeps the existing permissions deep link inside account settings', async () => {
    open('/center/identity')
    expect(await screen.findByText('speech.participate')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /成员权限/ })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: /安全/ })).toHaveAttribute('href', '/center/account/security')
  })

  it('saves the homepage quality in personal settings and restores the saved choice', () => {
    const view = open('/center/account/display')
    expect(screen.getByRole('link', { name: '显示' })).toHaveAttribute('aria-current', 'page')
    const select = screen.getByRole('combobox', { name: /粒子画质/ })
    expect(select).toHaveValue('')
    fireEvent.change(select, { target: { value: 'ultra' } })
    expect(readQualityPreference('student')).toBe('ultra')
    expect(readQualityPreference('other-student')).toBeUndefined()
    expect(readQualityPreference()).toBeUndefined()
    view.unmount()
    open('/center/account/display')
    const restored = screen.getByRole('combobox', { name: /粒子画质/ })
    expect(restored).toHaveValue('ultra')
    fireEvent.change(restored, { target: { value: '' } })
    expect(readQualityPreference('student')).toBeUndefined()
  })

  it('offers retry when plugin state loading fails', () => {
    states.isError = true
    states.error = new Error('offline')
    open('/center')
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(states.refetch).toHaveBeenCalledOnce()
  })
})

it('pins tools per account and rechecks plugin availability before displaying them', () => {
  const pinned = open('/center')
  fireEvent.click(screen.getByRole('button', { name: '置顶 课程表' }))
  expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('课程表')
  pinned.unmount()
  const restored = open('/center')
  expect(screen.getByRole('button', { name: '取消置顶 课程表' })).toHaveAttribute('aria-pressed', 'true')
  restored.unmount()
  useAuth.setState({ user: { ...useAuth.getState().user!, id: 'someone-else' } })
  open('/center')
  expect(screen.getByRole('button', { name: '置顶 课程表' })).toHaveAttribute('aria-pressed', 'false')
})
