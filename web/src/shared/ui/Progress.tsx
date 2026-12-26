import type { ReactNode } from 'react'
import { Progress as TProgress } from 'tdesign-react'
import './kit.css'

export function Progress({ value, label, tone, trailing }: {
  value?: number
  label: string
  tone?: 'danger' | 'success'
  trailing?: ReactNode
}) {
  const pct = value === undefined ? undefined : Math.round(Math.min(1, Math.max(0, value)) * 100)
  return <div className="progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
    {pct === undefined ? <span className="progress__pending" /> :
      <TProgress percentage={pct} label={false} strokeWidth={5}
        color={tone === 'danger' ? 'var(--td-error-color)' : tone === 'success' ? 'var(--td-success-color)' : 'var(--td-brand-color)'} />}
    <span className="num">{trailing ?? (pct === undefined ? '' : `${pct}%`)}</span>
  </div>
}
