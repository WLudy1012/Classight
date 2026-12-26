import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Field, Input } from './controls'

describe('forms', () => {
  it('keeps the label and external hint associated when validation fails', () => {
    const form = (error?: string) => <>
      <span id="extra">Required</span>
      <Field label="Name" hint="Use your full name" error={error}><Input id="name" aria-describedby="extra" /></Field>
    </>
    const { rerender } = render(form())
    const field = screen.getByLabelText('Name')
    expect(field).toHaveAccessibleDescription('Required Use your full name')
    expect(field).toHaveAttribute('id', 'name')
    rerender(form('Enter your name'))
    expect(field).toBeInvalid()
    expect(field).toHaveAccessibleDescription('Required Enter your name')
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your name')
  })

  it('hides a revealed password after focus leaves the control', () => {
    render(<><Field label="Password"><Input type="password" /></Field><input aria-label="Other" /></>)
    const input = screen.getByLabelText('Password')
    const toggle = screen.getByRole('button')
    expect(toggle).toHaveAttribute('aria-controls', input.id)
    input.focus()
    fireEvent.click(toggle)
    expect(input).toHaveAttribute('type', 'text')
    toggle.focus()
    expect(input).toHaveAttribute('type', 'text')
    fireEvent.blur(toggle, { relatedTarget: screen.getByLabelText('Other') })
    expect(input).toHaveAttribute('type', 'password')
  })
})
