import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { BlogContent } from './BlogContent'

it('renders Markdown headings and leaves old plain-text posts literal', () => {
  const { rerender } = render(<BlogContent body={'## 课堂笔记\n\n**复习重点**'} format="markdown" />)
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('课堂笔记')
  expect(screen.getByText('复习重点').tagName).toBe('STRONG')
  rerender(<BlogContent body="<strong>旧文章</strong>" />)
  expect(screen.getByText('<strong>旧文章</strong>').tagName).toBe('DIV')
})

it('keeps document formatting while removing active elements and attributes', () => {
  const { container } = render(<BlogContent format="html" body={'<h2 onclick="ignored()">读书笔记</h2><script>ignored()</script><img src="picture.png"><form><input></form>'} />)
  expect(screen.getByRole('heading', { level: 2 })).not.toHaveAttribute('onclick')
  expect(container.querySelector('script, img, form, input')).toBeNull()
})
