import {
  cloneElement, forwardRef, isValidElement, useId, useState, type AriaAttributes, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode,
  type SelectHTMLAttributes, type TextareaHTMLAttributes, type CSSProperties, type MouseEvent,
} from 'react'
import { Link, type LinkProps } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Avatar as TAvatar, Button as TButton, Empty, Loading, Skeleton as TSkeleton, Tag } from 'tdesign-react'
import { Icon, type IconName } from './Icon'
import './ui.css'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
type Size = 'sm' | 'md' | 'lg'
const sizes = { sm: 'small', md: 'medium', lg: 'large' } as const
const variants = {
  primary: { theme: 'primary', variant: 'base' },
  secondary: { theme: 'default', variant: 'outline' },
  ghost: { theme: 'default', variant: 'text' },
  danger: { theme: 'danger', variant: 'outline' },
} as const
const cls = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' ')

interface ButtonBase {
  variant?: Variant
  size?: Size
  icon?: IconName
  iconRight?: IconName
  loading?: boolean
  iconOnly?: boolean
}
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, ButtonBase {}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, iconRight, loading, iconOnly, children, type = 'button', onClick, ...rest }, ref,
) {
  return <TButton title={iconOnly ? rest['aria-label'] : undefined} {...rest} className={cls('ui-action', rest.className)} ref={ref} tag="button" type={type} {...variants[variant]} size={sizes[size]}
    onClick={onClick && (event => onClick(event as MouseEvent<HTMLButtonElement>))}
    shape={iconOnly ? 'square' : 'rectangle'} loading={loading} aria-busy={loading || undefined}
    icon={icon && <Icon name={icon} />} suffix={iconRight && !loading ? <Icon name={iconRight} /> : undefined}>
    {children}
  </TButton>
})

export interface LinkButtonProps extends LinkProps, ButtonBase {}

export function LinkButton({ variant = 'secondary', size = 'md', icon, iconRight, iconOnly, loading, className, children, onClick, ...rest }: LinkButtonProps) {
  const button = variants[variant]
  return <Link {...rest}
    className={cls('t-button', 'ui-action', `t-button--theme-${button.theme}`, `t-button--variant-${button.variant}`, size === 'sm' && 't-size-s', size === 'lg' && 't-size-l', iconOnly && 't-button--shape-square', loading && 't-is-disabled', className)}
    aria-disabled={loading || undefined} aria-busy={loading || undefined} onClick={loading ? (e) => e.preventDefault() : onClick}>
    {loading ? <Loading size="small" inheritColor /> : icon && <Icon name={icon} />}
    {children && <span className="t-button__text">{children}</span>}
    {iconRight && !loading && <span className="t-button__suffix"><Icon name={iconRight} /></span>}
  </Link>
}

interface FieldProps { label: ReactNode; hint?: ReactNode; error?: string; children: ReactNode; className?: string }

export function Field({ label, hint, error, children, className }: FieldProps) {
  const uid = useId()
  const messageId = uid + '-note'
  const note = error ? <span id={messageId} className="field__error" role="alert">{error}</span>
    : hint && <span id={messageId} className="field__hint">{hint}</span>
  if (isValidElement<AriaAttributes & { id?: string }>(children)
    && [Input, Textarea, Select, 'input', 'textarea', 'select'].some(type => type === children.type)) {
    const id = children.props.id ?? uid
    return <div className={cls('field', className)}>
      <label className="field__label" htmlFor={id}>{label}</label>
      {cloneElement(children, {
        id,
        'aria-invalid': error ? true : children.props['aria-invalid'],
        'aria-describedby': cls(children.props['aria-describedby'], note ? messageId : undefined) || undefined,
      })}
      {note}
    </div>
  }
  return <label className={cls('field', className)}>
    <span className="field__label">{label}</span>
    {children}
    {note}
  </label>
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(function Input(
  { invalid, className, ...rest }, ref,
) {
  const props = { ...rest, 'aria-invalid': rest['aria-invalid'] ?? (invalid || undefined), className: cls('t-input', 'input', rest.disabled && 't-is-disabled', invalid && 't-is-error', className) }
  return rest.type === 'password' ? <PasswordInput ref={ref} {...props} /> : <input ref={ref} {...props} />
})

const PasswordInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function PasswordInput(props, ref) {
  const { t } = useTranslation()
  const [visible, setVisible] = useState(false)
  const label = t(visible ? 'common.hideValue' : 'common.showValue')
  return <span className="secret-input" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setVisible(false) }}>
    <input ref={ref} {...props} type={visible ? 'text' : 'password'} />
    <button type="button" disabled={props.disabled} aria-controls={props.id} title={label} aria-label={label}
      onMouseDown={e => { if (e.currentTarget.previousElementSibling === document.activeElement) e.preventDefault() }}
      onClick={e => {
        if (!e.currentTarget.parentElement?.contains(document.activeElement)) e.currentTarget.focus()
        setVisible(value => !value)
      }}>
      <Icon name={visible ? 'eyeOff' : 'eye'} size={18} />
    </button>
  </span>
})

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(
  function Textarea({ invalid, className, ...rest }, ref) {
    return <textarea ref={ref} className={cls('t-textarea__inner', 'textarea', className)} {...rest} aria-invalid={rest['aria-invalid'] ?? (invalid || undefined)} />
  },
)

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, ...rest }, ref) {
  return <select ref={ref} className={cls('t-input', 'select', rest.disabled && 't-is-disabled', className)} {...rest} />
})

type ToggleProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: ReactNode }
export function Switch({ label, ...rest }: ToggleProps) {
  return <label className="switch"><input type="checkbox" role="switch" {...rest} /><span>{label}</span></label>
}
export function Checkbox({ label, ...rest }: ToggleProps) {
  return <label className="check"><input type="checkbox" {...rest} /><span>{label}</span></label>
}

export function Badge({ tone, children }: { tone?: 'success' | 'danger' | 'solid'; children: ReactNode }) {
  return <Tag size="small" theme={tone === 'solid' ? 'primary' : tone ?? 'default'} variant={tone === 'solid' ? 'dark' : 'light'}>{children}</Tag>
}

export function Avatar({ name, src, size = 36 }: { name: string; src?: string; size?: number }) {
  return <TAvatar className="avatar classight-avatar" size={`${size}px`} image={src} alt={name}>
    {Array.from(name.trim())[0]?.toUpperCase() ?? '·'}
  </TAvatar>
}

export function Spinner({ label }: { label?: string }) {
  return <span role={label ? 'status' : undefined} aria-label={label}><Loading size="small" /></span>
}
export function Skeleton({ w = '100%', h = 16, style }: { w?: number | string; h?: number | string; style?: CSSProperties }) {
  const length = (value: number | string) => typeof value === 'number' ? `${value}px` : value
  return <TSkeleton aria-hidden="true" animation="gradient" style={{ width: w, ...style }} rowCol={[{ width: '100%', height: length(h), type: 'rect', margin: '0' }]} />
}

export function StateView({ icon, title, body, action }: { icon?: IconName; title: ReactNode; body?: ReactNode; action?: ReactNode }) {
  return <div className="state" role="status"><Empty
    image={icon ? <span className="state__icon"><Icon name={icon} size={28} /></span> : undefined}
    title={title} description={body ?? false} action={action ? <>{action}</> : undefined} /></div>
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const { t } = useTranslation()
  const pages = Math.max(1, Math.ceil(total / pageSize))
  return <nav className="pagination" aria-label={t('common.pagination.total', { count: total })}>
    <span>{t('common.pagination.total', { count: total })}</span>
    <div className="pagination__nav">
      <Button size="sm" variant="ghost" iconOnly icon="chevronLeft" aria-label={t('common.prev')} disabled={page <= 1} onClick={() => onPage(page - 1)} />
      <span className="num">{page} / {pages}</span>
      <Button size="sm" variant="ghost" iconOnly icon="chevronRight" aria-label={t('common.next')} disabled={page >= pages} onClick={() => onPage(page + 1)} />
    </div>
  </nav>
}
