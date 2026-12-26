import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { initI18n, setLanguage } from '@/shared/i18n'
import { SecretDialog } from './users'

afterEach(cleanup)

describe('temporary password handoff', () => {
  it('selects the new password for manual copying when clipboard writes fail', async () => {
    initI18n()
    setLanguage('zh')
    const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    const writeText = vi.fn().mockRejectedValue(new Error('denied'))
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    try {
      const password = 'latest-test-password'
      render(<SecretDialog title="账户密码" password={password} onClose={() => {}} />)
      fireEvent.click(screen.getByRole('button', { name: '复制' }))
      expect(await screen.findByRole('status')).toHaveTextContent('手动复制')
      expect(writeText).toHaveBeenCalledWith(password)
      expect(window.getSelection()?.toString()).toBe(password)
      expect(screen.queryByText('已复制')).not.toBeInTheDocument()
    } finally {
      if (original) Object.defineProperty(navigator, 'clipboard', original)
      else Reflect.deleteProperty(navigator, 'clipboard')
    }
  })
})
