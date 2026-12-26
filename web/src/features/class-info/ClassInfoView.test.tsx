import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAuth } from '@/features/auth/store'
import { classApi, siteApi, type ClassOverview, type SitePublic } from '@/shared/api'
import { initI18n, setLanguage } from '@/shared/i18n'
import { siteKey } from '@/shared/site'
import ClassPage from './ClassPage'

const overview: ClassOverview = {
  profile: { id: 'demo', name: '一班', motto: '', intro: '', version: 1, foundedOn: '2026-04-01' },
  stats: { memberCount: 0, timelineCount: 0, foundedYears: 0 }, latestTimeline: [], membersPreview: [],
}

beforeEach(() => {
  initI18n()
  setLanguage('zh')
  useAuth.setState({ status: 'anonymous', user: null })
})
afterEach(() => { vi.restoreAllMocks() })

function renderClass(isPublic: boolean, cached = false, failFirst = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const settings = vi.spyOn(siteApi, 'public').mockResolvedValue({ className: '一班', classInfoPublic: isPublic } as SitePublic)
  if (failFirst) settings.mockRejectedValueOnce(new Error('Network unavailable'))
  client.setQueryData(siteKey, { className: '一班', classInfoPublic: cached || isPublic })
  if (cached) client.setQueryData(['class', 'overview', 'zh', null], { ...overview, profile: { ...overview.profile, motto: '曾经公开的资料' } })
  client.setQueryData(['class', 'overview', 'zh', 'signed-in-member'], { ...overview, profile: { ...overview.profile, motto: '仅成员可读' } })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/class']}><ClassPage /></MemoryRouter></QueryClientProvider>)
}

it('shows a sign-in action without requesting a private roster or reusing a signed-in preview', async () => {
  const info = vi.spyOn(classApi, 'overview')
  const members = vi.spyOn(classApi, 'members')
  const events = vi.spyOn(classApi, 'timeline')
  renderClass(false)
  await screen.findByText('登录后可查看班级信息')
  expect(screen.getByRole('link', { name: '登录' })).toHaveAttribute('href', '/login')
  expect(screen.queryByRole('link', { name: '工作台' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: '同学空间' })).not.toBeInTheDocument()
  expect(screen.queryByText('仅成员可读')).not.toBeInTheDocument()
  for (const request of [info, members, events]) expect(request).not.toHaveBeenCalled()
})

it('keeps cached guest data hidden while rechecking public access and after a failed check', async () => {
  const members = vi.spyOn(classApi, 'members')
  const events = vi.spyOn(classApi, 'timeline')
  renderClass(false, true, true)
  expect(screen.queryByText('曾经公开的资料')).not.toBeInTheDocument()
  const retry = await screen.findByRole('button', { name: '重试' })
  expect(screen.queryByText('曾经公开的资料')).not.toBeInTheDocument()
  fireEvent.click(retry)
  await screen.findByText('登录后可查看班级信息')
  expect(screen.queryByText('曾经公开的资料')).not.toBeInTheDocument()
  expect(members).not.toHaveBeenCalled()
  expect(events).not.toHaveBeenCalled()
})

it('shows the class name when no motto is set and distinguishes empty lists from failed searches', async () => {
  vi.spyOn(classApi, 'overview').mockResolvedValue(overview)
  const empty = { items: [], total: 0, page: 1, pageSize: 10 }
  vi.spyOn(classApi, 'members').mockResolvedValue(empty)
  vi.spyOn(classApi, 'timeline').mockResolvedValue(empty)
  renderClass(true)
  expect(screen.getByRole('link', { name: '登录' })).toHaveAttribute('href', '/login')
  expect(await screen.findByRole('heading', { name: '一班', level: 1 })).toBeInTheDocument()
  expect(await screen.findByText('暂无公开的同学资料')).toBeInTheDocument()
  expect(await screen.findByText('时间线还没有记录')).toBeInTheDocument()
})
