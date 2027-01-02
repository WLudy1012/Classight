import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { authApi, siteApi, type SitePublic } from '@/shared/api'
import * as client from '@/shared/api/client'
import { initI18n, setLanguage } from '@/shared/i18n'
import { siteKey } from '@/shared/site'
import { LoginPage, RegisterPage } from './AuthPages'
import { useCaptcha } from './Captcha'
import { CaptchaWidget } from './CaptchaWidget'
import { useAuth } from './store'

beforeEach(() => {
  initI18n()
  setLanguage('zh')
  useAuth.setState({ status: 'anonymous', user: null })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function page(path: string, registrationMode: 'closed' | 'invite' | 'apply') {
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  cache.setQueryData(siteKey, { className: '一班', registrationMode })
  vi.spyOn(siteApi, 'public').mockResolvedValue({ className: '一班', registrationMode } as SitePublic)
  render(<QueryClientProvider client={cache}><MemoryRouter initialEntries={[path]}>
    {path.startsWith('/login') ? <LoginPage /> : <RegisterPage />}
  </MemoryRouter></QueryClientProvider>)
}

it('keeps a closed registration page free of forms and preserves the original login destination', async () => {
  const request = vi.spyOn(client, 'get')
  page('/register?returnTo=%2Fadmin%2Fplugins%3Fq%3Dchat', 'closed')
  expect(await screen.findByText(/当前不开放注册/)).toBeVisible()
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: '去登录' })).toHaveAttribute('href', '/login?returnTo=%2Fadmin%2Fplugins%3Fq%3Dchat')
  expect(request).not.toHaveBeenCalled()
})

it('removes the invitation link and redundant workspace navigation when registration is closed', async () => {
  vi.spyOn(client, 'get').mockResolvedValue({ enabled: false })
  page('/login?returnTo=%2Fadmin%2Fplugins', 'closed')
  await screen.findByRole('heading', { name: '登录 一班' })
  expect(screen.getByText('登录后返回刚才访问的页面')).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: '用邀请码注册' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: '工作台' })).not.toBeInTheDocument()
})

it('submits an application instead of registering immediately, then shows its review state', async () => {
  localStorage.clear()
  vi.spyOn(client, 'get').mockResolvedValue({ enabled: false })
  vi.spyOn(authApi, 'submitRegistrationApplication').mockResolvedValue({ id: 'app-1', status: 'pending', message: 'ok' })
  vi.spyOn(authApi, 'registrationApplication').mockResolvedValue({
    id: 'app-1', username: 'apply_one', displayName: '申请同学', status: 'pending', createdAt: '2027-01-02T06:00:00Z', reviewNote: null, reviewedAt: null,
  })
  page('/register', 'apply')
  await screen.findByText(/填写信息提交注册申请/)
  fireEvent.change(screen.getByLabelText('用户名'), { target: { value: ' apply_one ' } })
  fireEvent.change(screen.getByLabelText('显示名称'), { target: { value: '申请同学' } })
  fireEvent.change(screen.getByLabelText('设置密码'), { target: { value: 'ApplyPass12345!' } })
  fireEvent.change(screen.getByLabelText('确认密码'), { target: { value: 'ApplyPass12345!' } })
  const submit = screen.getByRole('button', { name: '提交注册申请' })
  await waitFor(() => expect(submit).toBeEnabled())
  fireEvent.click(submit)
  await waitFor(() => expect(authApi.submitRegistrationApplication).toHaveBeenCalledWith(expect.objectContaining({
    username: 'apply_one', displayName: '申请同学', password: 'ApplyPass12345!',
  })))
  expect(await screen.findByText(/正在等待管理员审核/)).toBeVisible()
  expect(authApi.registrationApplication).toHaveBeenCalledWith('app-1')
  expect(localStorage.getItem('classight.registrationApplicationId')).toBe('app-1')
  localStorage.clear()
})

it('keeps login fields on verification retry and blocks submission until settings are loaded', async () => {
  const request = vi.spyOn(client, 'get').mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ enabled: false })
  const login = vi.spyOn(useAuth.getState(), 'login').mockResolvedValue()
  page('/login', 'invite')
  expect(await screen.findByRole('link', { name: '用邀请码注册' })).toHaveAttribute('href', '/register')
  const account = screen.getByLabelText('用户名或邮箱')
  const password = screen.getByLabelText('密码')
  const submit = screen.getByRole('button', { name: '登录' })
  fireEvent.change(account, { target: { value: ' student ' } })
  fireEvent.change(password, { target: { value: 'sample' } })
  const retry = await screen.findByRole('button', { name: '重试' })
  expect(screen.getByRole('alert')).toHaveTextContent('人机验证暂时不可用')
  expect(submit).toBeDisabled()
  fireEvent.submit(submit.closest('form')!)
  expect(login).not.toHaveBeenCalled()
  fireEvent.click(retry)
  await waitFor(() => expect(submit).toBeEnabled())
  expect(request).toHaveBeenCalledTimes(2)
  expect(account).toHaveValue(' student ')
  expect(password).toHaveValue('sample')
  fireEvent.click(submit)
  await waitFor(() => expect(login).toHaveBeenCalledWith({ account: 'student', password: 'sample', captcha: undefined }))
})

it('keeps registration unavailable on invalid verification settings', async () => {
  vi.spyOn(client, 'get').mockResolvedValue({})
  const register = vi.spyOn(useAuth.getState(), 'register').mockResolvedValue()
  page('/register', 'invite')
  await screen.findByRole('button', { name: '重试' })
  expect(screen.getByLabelText('真实姓名（选填）')).not.toBeRequired()
  for (const label of ['邀请码', '用户名', '显示名称', '设置密码']) {
    fireEvent.change(screen.getByLabelText(label), { target: { value: 'example' } })
  }
  const submit = screen.getByRole('button', { name: '注册并进入' })
  expect(submit).toBeDisabled()
  fireEvent.submit(submit.closest('form')!)
  expect(register).not.toHaveBeenCalled()
})

it('requires a fresh verification after the provider configuration changes', async () => {
  const cache = new QueryClient()
  const key = ['auth', 'captcha']
  cache.setQueryData(key, { enabled: true, provider: 'tencent', siteKey: 'first' })
  const { result } = renderHook(() => useCaptcha(), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={cache}>{children}</QueryClientProvider>,
  })
  expect(result.current.ready).toBe(false)
  act(() => result.current.setProof({ token: 'example' }))
  expect(result.current.ready).toBe(true)
  act(() => { cache.setQueryData(key, { enabled: true, provider: 'tencent', siteKey: 'second' }) })
  await waitFor(() => expect(result.current.ready).toBe(false))
  expect(result.current.proof).toBeUndefined()
})

it('allows retry after a verification script timeout and removes the failed script', async () => {
  vi.useFakeTimers()
  const proof = vi.fn()
  const script = () => document.head.querySelector<HTMLScriptElement>('script[src*="TJCaptcha"]')
  render(<CaptchaWidget config={{ enabled: true, provider: 'tencent', siteKey: 'demo' }} onProof={proof} />)
  const first = script()
  expect(first).toBeTruthy()
  await act(async () => { await vi.advanceTimersByTimeAsync(20_000) })
  expect(script()).toBeNull()
  expect(proof).toHaveBeenLastCalledWith(undefined)
  fireEvent.click(screen.getByRole('button', { name: '重试' }))
  expect(script()).toBeTruthy()
  expect(script()).not.toBe(first)
  await act(async () => { fireEvent.error(script()!) })
  expect(screen.getByRole('alert')).toHaveTextContent('验证加载失败')
})
