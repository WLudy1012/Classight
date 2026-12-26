import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useAuth } from '@/features/auth/store'
import { api, configureApi, type TransportRequest } from '@/shared/api'
import { initI18n } from '@/shared/i18n'
import { PersonalTokensPanel } from './PersonalTokens'

afterEach(() => {
  cleanup()
  useAuth.setState({ user: null, status: 'anonymous' })
  vi.unstubAllEnvs()
  configureApi()
})

it('issues a named token with the required scopes, shows each new secret once and revokes it', async () => {
  vi.stubEnv('VITE_API_MODE', 'http')
  await initI18n().changeLanguage('en')
  useAuth.setState({ status: 'authenticated', user: {
    id: 'member-1', username: 'reader', displayName: 'Reader', roles: ['Member'], permissions: ['blog.write'],
    bio: '', version: 1, createdAt: '2026-01-01T00:00:00Z',
  } })
  const token = { id: 'token-1', name: 'Blog sync', scopes: ['profile.read', 'blog.write', 'blog.read', 'announcements.read'], expiresAt: null, lastUsedAt: null }
  const url = '/me/tokens'
  let listed = false
  const transport = vi.fn(async ({ method, path }: TransportRequest) => {
    if (method === 'GET' && path === url) return { status: 200, body: {
      tokens: listed ? [token] : [], availableScopes: token.scopes, scopeRequirements: { 'blog.write': ['blog.read', 'announcements.read'] },
    } }
    if (method === 'POST' && path === url) { listed = true; return { status: 201, body: { token, secret: 'first-secret' } } }
    if (method === 'POST' && path === url + '/token-1/rotate') return { status: 200, body: { token, secret: 'rotated-secret' } }
    if (method === 'DELETE' && path === url + '/token-1') { listed = false; return { status: 204, body: undefined } }
    throw new Error(`Unexpected request ${method} ${path}`)
  })
  api.setTransport(transport)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><PersonalTokensPanel /></QueryClientProvider>)
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  const closeSecret = async (value: string) => {
    expect(await screen.findByDisplayValue(value)).toHaveAttribute('readonly')
    click('Saved, close')
    expect(screen.queryByDisplayValue(value)).not.toBeInTheDocument()
  }

  await screen.findByText('No personal tokens yet.')
  click('Create token')
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: ' Blog sync ' } })
  fireEvent.click(screen.getByRole('checkbox', { name: /blog\.write/ }))
  for (const scope of [/blog\.read/, /announcements\.read/]) expect(screen.getByRole('checkbox', { name: scope })).toBeChecked()
  click('Create')
  await closeSecret('first-secret')
  expect(transport).toHaveBeenCalledWith(expect.objectContaining({
    method: 'POST', path: url, body: { name: token.name, scopes: expect.arrayContaining(token.scopes), expiresAt: expect.any(String) },
  }))
  await screen.findByText(token.name)
  click('Rotate')
  click('Confirm')
  await closeSecret('rotated-secret')
  click('Revoke')
  click('Confirm')
  await waitFor(() => expect(screen.getByText('No personal tokens yet.')).toBeInTheDocument())
  expect(screen.queryByText(token.name)).not.toBeInTheDocument()
}, 15_000)
