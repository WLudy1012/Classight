import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import SystemAdmin from './system'
import { useAuth } from '@/features/auth/store'
import { adminApi, api, authApi } from '@/shared/api'
import { mockTransport } from '@/shared/api/mock/transport'
import { resetDb } from '@/shared/api/mock/db'
import { initI18n, setLanguage } from '@/shared/i18n'

function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><SystemAdmin /></QueryClientProvider>)
}

beforeEach(async () => {
  localStorage.clear()
  resetDb()
  initI18n()
  setLanguage('zh')
  api.setTransport(mockTransport(0))
  api.setAccessToken(null)
  api.setRefresher(async () => null, () => {})
  const result = await authApi.login({ account: 'admin', password: 'Admin123!' })
  api.setAccessToken(result.accessToken)
  useAuth.setState({ status: 'authenticated', user: result.user })
})
afterEach(cleanup)

describe('admin low-level system configuration', () => {
  it('shows the database form and tests the connection', async () => {
    open()
    expect(await screen.findByRole('heading', { name: '数据库与底层设置' })).toBeInTheDocument()
    expect(screen.getByLabelText('连接字符串')).toHaveValue('Host=localhost;Port=5432;Database=classight;Username=classight;Password=demo-password')
    fireEvent.click(screen.getByRole('button', { name: '测试连接' }))
    expect(await screen.findByText('连接成功 · Mock 1.0')).toBeInTheDocument()
    expect(screen.getByText(/当前连接：PostgreSQL · 已连接/)).toBeInTheDocument()
  })

  it('saves JWT and optional-service options to the configuration', async () => {
    open()
    await screen.findByRole('heading', { name: '数据库与底层设置' })
    fireEvent.change(screen.getByLabelText('签发者（Issuer）'), { target: { value: 'classight-custom' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(async () => expect((await adminApi.systemConfig()).jwt.issuer).toBe('classight-custom'))
    expect(screen.getByText('以下选项保存到本地配置文件后需重启服务才会生效；更改签发者/受众会使现有登录令牌失效。')).toBeInTheDocument()
  })
})
