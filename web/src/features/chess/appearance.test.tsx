import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { useAuth } from '@/features/auth/store'
import { initI18n, setLanguage } from '@/shared/i18n'
import type { UserSelf } from '@/shared/api'
import { AppearanceButton } from './AppearanceButton'
import { boardProps, defaults, useBoardAppearance } from './appearance'
import { readBoardImage } from './appearance-image'
import { useWords } from './words'

const key = 'classight.chess.appearance.v1.me'
function Preview() {
  const appearance = useBoardAppearance()
  return <>
    <AppearanceButton w={useWords()} />
    <output data-testid="appearance">{appearance.theme['--gb-sq-dark']} / {String(appearance.showCoordinates)}</output>
  </>
}

beforeEach(() => {
  initI18n()
  setLanguage('zh')
  useAuth.setState({ user: { id: 'me' } as UserSelf })
})

afterEach(() => {
  cleanup()
  localStorage.removeItem(key)
  useAuth.setState({ user: null })
})

it('previews changes, persists them on confirmation, restores defaults, and notifies mounted boards', async () => {
  const { unmount } = render(<Preview />)
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  click('棋盘外观')
  expect(await screen.findByRole('grid', { name: '棋盘预览' })).toBeInTheDocument()
  expect(screen.getByLabelText('棋盘主题').children).toHaveLength(23)
  expect(screen.getByLabelText('棋子样式').children).toHaveLength(5)
  fireEvent.change(screen.getByLabelText('深色格'), { target: { value: '#123456' } })
  fireEvent.click(screen.getByRole('switch', { name: '显示坐标' }))
  expect(screen.getByTestId('appearance')).toHaveTextContent('#748d7b / true')
  click('保存外观')
  expect(screen.getByTestId('appearance')).toHaveTextContent('#123456 / false')
  unmount()
  render(<Preview />)
  expect(screen.getByTestId('appearance')).toHaveTextContent('#123456 / false')
  click('棋盘外观')
  await screen.findByText('恢复默认')
  click('恢复默认')
  click('保存外观')
  await waitFor(() => expect(screen.getByTestId('appearance')).toHaveTextContent('#748d7b / true'))
  expect(localStorage.getItem(key)).toBeNull()
})

it('discards invalid browser settings and restricts piece images to the requested piece and color', () => {
  localStorage.setItem(key, JSON.stringify({ board: '__proto__', pieces: 'unknown', dark: '#fff', coordinates: false }))
  render(<Preview />)
  expect(screen.getByTestId('appearance')).toHaveTextContent('#748d7b / false')
  const src = 'data:image/webp;base64,AAAA'
  const props = boardProps({ ...defaults, overrides: { 2: src }, background: src, opacity: 50 })
  expect(props.theme['--gb-sq-light']).toBe('#eae5cd80')
  expect(props.style?.backgroundImage).toContain(src)
  const { container } = render(<>{props.pieces({ cell: 2, square: 1 })}{props.pieces({ cell: 8, square: 62 })}</>)
  const images = container.querySelectorAll('img')
  expect(images[0]).toHaveAttribute('src', src)
  expect(images[1]).not.toHaveAttribute('src', src)
})

it('checks image data before decoding it', async () => {
  const renamed = new File(['invalid'], 'piece.png', { type: 'image/png' })
  await expect(readBoardImage(renamed, 'piece')).rejects.toThrow('format')
})
