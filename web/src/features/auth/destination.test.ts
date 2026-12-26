import { expect, it } from 'vitest'
import { loginDestination } from './destination'

const origin = 'https://class.example'
const requested = (path: string) => new URLSearchParams({ returnTo: path }).toString()

it('restores the full independent administration route or the protected workspace route', () => {
  expect(loginDestination(requested('/admin/plugins?q=chat#runtime'), undefined, origin)).toBe('/admin/plugins?q=chat#runtime')
  expect(loginDestination('', '/center/blog?draft=1', origin)).toBe('/center/blog?draft=1')
})

it.each(['https://outside.example/admin', '//outside.example/admin', '/\\outside.example', '/admin/../login', '/administrator', '/.//outside.example'])('rejects a return URL outside administration: %s', path => {
  expect(loginDestination(requested(path), undefined, origin)).toBe('/center')
})
