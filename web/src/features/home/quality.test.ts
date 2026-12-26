import { afterEach, describe, expect, it, vi } from 'vitest'
import { detectQuality, downgrade, parseQuality } from './quality'

describe('homepage quality', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    sessionStorage.clear()
  })

  it('honors Ultra by URL or site default even after a performance downgrade', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as WebGL2RenderingContext)
    expect(downgrade('medium')).toBe('low')
    expect(detectQuality('high', true)).toBe('low')
    expect(detectQuality('high', true, parseQuality('ultra'))).toBe('ultra')
    expect(detectQuality('ultra', true)).toBe('ultra')
  })

  it('shows the static title when a manual graphics tier cannot run on the device', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    expect(detectQuality('high', false, parseQuality('ultra'))).toBe('static')
    expect(parseQuality('invalid')).toBeUndefined()
  })
})
