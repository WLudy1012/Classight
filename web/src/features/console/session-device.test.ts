import { expect, it } from 'vitest'
import { sessionDevice } from './session-device'

it.each([
  ['Mozilla/5.0 (Windows NT 10.0) Chrome/130.0.0.0 Safari/537.36 Edg/130.0', 'Edge 130 · Windows'],
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.1 Mobile/1 Safari/604.1', 'Safari 18 · iOS'],
  ['Mozilla/5.0 (Linux; Android 14) Chrome/120.0 Mobile Safari/537.36 MicroMessenger/8.0', 'WeChat 8 · Android'],
  ['Mozilla/5.0 (Linux; Android 13) Firefox/129.0', 'Firefox 129 · Android'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/135.0 Safari/537.36', 'Chrome 135 · macOS'],
  ['  School computer  ', 'School computer'],
  ['x'.repeat(300), ''],
  ['', ''],
])('summarizes the session as %s', (agent, name) => {
  expect(sessionDevice(agent)).toBe(name)
})
