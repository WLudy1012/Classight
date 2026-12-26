import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import ChatPage from './ChatPage'
import { useAuth } from '@/features/auth/store'
import { api, authApi } from '@/shared/api'
import { mockTransport } from '@/shared/api/mock/transport'
import { resetDb } from '@/shared/api/mock/db'
import { initI18n, setLanguage } from '@/shared/i18n'

function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter><ChatPage /></MemoryRouter></QueryClientProvider>)
}

async function signIn(account: string, password: string) {
  const result = await authApi.login({ account, password })
  api.setAccessToken(result.accessToken)
  useAuth.setState({ status: 'authenticated', user: result.user })
  return result.user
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

describe('chat workspace', () => {
  it('opens the class conversation and posts a message', async () => {
    await signIn('student', 'Student123!')
    open()
    expect(await screen.findByRole('heading', { name: '班级群聊', level: 2 })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('输入消息'), { target: { value: '大家好' } })
    fireEvent.click(screen.getByRole('button', { name: '发送' }))
    expect(await screen.findByText('大家好')).toBeInTheDocument()
  })

  it('starts a direct conversation with a classmate', async () => {
    await signIn('student', 'Student123!')
    open()
    await screen.findByRole('heading', { name: '班级群聊', level: 2 })
    fireEvent.click(screen.getByRole('button', { name: '发起私聊' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(await screen.findByRole('button', { name: /周老师/ }))
    fireEvent.click(screen.getByRole('button', { name: '创建' }))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    expect(await screen.findByRole('heading', { name: '周老师', level: 2 })).toBeInTheDocument()
    expect(screen.getByText('只有你们两人可见')).toBeInTheDocument()
  })

  it('creates a group with a title and selected members', async () => {
    await signIn('student', 'Student123!')
    open()
    await screen.findByRole('heading', { name: '班级群聊', level: 2 })
    fireEvent.click(screen.getByRole('button', { name: '新建群聊' }))
    await screen.findByRole('dialog')
    fireEvent.change(screen.getByLabelText('群聊名称'), { target: { value: '期末复习' } })
    fireEvent.click(await screen.findByRole('button', { name: /周老师/ }))
    fireEvent.click(await screen.findByRole('button', { name: /管理员/ }))
    fireEvent.click(screen.getByRole('button', { name: '创建' }))
    expect(await screen.findByRole('heading', { name: '期末复习', level: 2 })).toBeInTheDocument()
    expect(screen.getByText('3 位成员')).toBeInTheDocument()
  })
})

it('keeps drafts separate when switching rooms and clears the one sent', async () => {
  await signIn('student', 'Student123!')
  open()
  await screen.findByRole('heading', { name: '班级群聊', level: 2 })
  fireEvent.change(screen.getByLabelText('输入消息'), { target: { value: '班级草稿' } })
  fireEvent.click(screen.getByRole('button', { name: '发起私聊' }))
  fireEvent.click(await screen.findByRole('button', { name: /周老师/ }))
  fireEvent.click(screen.getByRole('button', { name: '创建' }))
  await screen.findByRole('heading', { name: /周老师/, level: 2 })
  expect(screen.getByLabelText('输入消息')).toHaveValue('')
  fireEvent.change(screen.getByLabelText('输入消息'), { target: { value: '给老师' } })
  fireEvent.click(screen.getByRole('button', { name: /班级草稿/ }))
  expect(screen.getByLabelText('输入消息')).toHaveValue('班级草稿')
  fireEvent.click(screen.getByRole('button', { name: '发送' }))
  await waitFor(() => expect(screen.getByLabelText('输入消息')).toHaveValue(''))
  fireEvent.click(screen.getByRole('button', { name: /给老师/ }))
  expect(screen.getByLabelText('输入消息')).toHaveValue('给老师')
})
