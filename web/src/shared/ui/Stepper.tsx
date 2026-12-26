import { type ReactNode } from 'react'
import { Steps } from 'tdesign-react'
import { useMediaQuery } from '../hooks'
import { Icon } from './Icon'
import './kit.css'

export type StepState = 'done' | 'todo' | 'error' | 'locked'
export interface StepItem { key: string; label: ReactNode; state: StepState; note?: ReactNode }

export function Stepper({ steps, current, onSelect, label }: {
  steps: StepItem[]
  current: string
  onSelect?: (key: string) => void
  label: string
}) {
  const compact = useMediaQuery('(max-width: 899px)')
  if (compact) return <nav className="stepper" aria-label={label}>
    <ol className="stepper__track">
      {steps.map((step, i) => <li key={step.key} data-state={step.state}>
        <button type="button" disabled={step.state === 'locked' || !onSelect}
          aria-current={step.key === current ? 'step' : undefined} onClick={() => onSelect?.(step.key)}>
          <span className="stepper__dot" aria-hidden>{step.state === 'done' && step.key !== current ? <Icon name="check" size={15} /> : i + 1}</span>
          <span className="sr-only">{step.label}</span>
        </button>
      </li>)}
    </ol>
  </nav>
  return <nav className="stepper" aria-label={label}>
    <Steps layout="vertical" current={current} readOnly>
      {steps.map((step) => <Steps.StepItem key={step.key} value={step.key}
        status={step.state === 'error' ? 'error' : step.key === current ? 'process' : step.state === 'done' ? 'finish' : 'default'}
        title={onSelect ? <button type="button" className="stepper__btn" disabled={step.state === 'locked'}
          aria-current={step.key === current ? 'step' : undefined} onClick={() => onSelect(step.key)}>{step.label}</button> : step.label}
        content={step.note} />)}
    </Steps>
  </nav>
}
