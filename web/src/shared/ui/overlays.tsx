import { useId, useRef, type ReactNode, type RefObject } from 'react'
import { Dialog as TDialog, Message } from 'tdesign-react'
import { useTranslation } from 'react-i18next'
import { create } from 'zustand'
import { Button } from './controls'
import './ui.css'

interface DialogProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  children: ReactNode
  footer?: ReactNode
  size?: 'md' | 'lg' | 'full'
  flush?: boolean
  actions?: ReactNode
  initialFocus?: RefObject<HTMLElement | null>
}

const widths = { md: 'min(560px, 94vw)', lg: 'min(960px, 94vw)', full: 'calc(100vw - 24px)' }

export function Dialog({ open, onClose, title, children, footer, size = 'md', flush, actions, initialFocus }: DialogProps) {
  const { t } = useTranslation()
  const titleId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const accessibility = { role: 'dialog', 'aria-modal': true, 'aria-labelledby': titleId }
  return <TDialog visible={open} onClose={onClose} attach="body" placement="center" width={widths[size]}
    {...accessibility} destroyOnClose closeBtn={false}
    confirmOnEnter={false} closeOnEscKeydown closeOnOverlayClick
    focusable={{ defaultFocus: () => initialFocus?.current ?? heading.current, focusTrap: true, focusTriggerAfterClose: true }}
    dialogClassName={`classight-dialog classight-dialog--${size}${flush ? ' classight-dialog--flush' : ''}`}
    header={<div className="classight-dialog__head">
      <h2 id={titleId} ref={heading} tabIndex={-1}>{title}</h2>
      <div className="classight-dialog__tools">{actions}
        <Button iconOnly size="sm" variant="ghost" icon="close" aria-label={t('common.close')} onClick={onClose} />
      </div>
    </div>}
    footer={footer ? <div className="classight-dialog__foot">{footer}</div> : false}>
    {open && children}
  </TDialog>
}

export function ConfirmDialog({ open, title, body, confirmLabel, danger, loading, onConfirm, onClose }: {
  open: boolean
  title: ReactNode
  body?: ReactNode
  confirmLabel?: string
  danger?: boolean
  loading?: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  return <Dialog open={open} onClose={onClose} title={title} footer={<>
    <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
    <Button variant={danger ? 'danger' : 'primary'} loading={loading} onClick={onConfirm}>{confirmLabel ?? t('common.confirm')}</Button>
  </>}>{body}</Dialog>
}

interface ToastItem { id: number; kind: 'success' | 'error' | 'info'; message: string }
let nextToast = 0
const useToastStore = create<{
  items: ToastItem[]
  push: (kind: ToastItem['kind'], message: string) => void
  dismiss: (id: number) => void
}>((set) => ({
  items: [],
  push: (kind, message) => set((s) => ({ items: [...s.items, { id: ++nextToast, kind, message }].slice(-4) })),
  dismiss: (id) => set((s) => ({ items: s.items.filter((item) => item.id !== id) })),
}))

export const toast = {
  success: (m: string) => useToastStore.getState().push('success', m),
  error: (m: string) => useToastStore.getState().push('error', m),
  info: (m: string) => useToastStore.getState().push('info', m),
}

export function ToastHost() {
  const { t } = useTranslation()
  const items = useToastStore((s) => s.items)
  const dismiss = useToastStore((s) => s.dismiss)
  return <div className="toasts" aria-live="polite">
    {items.map(({ id, kind, message }) => <div key={id} role={kind === 'error' ? 'alert' : 'status'}>
      <Message theme={kind} duration={kind === 'error' ? 6000 : 3500} onClose={() => dismiss(id)}
        closeBtn={<Button size="sm" variant="ghost" icon="close" iconOnly aria-label={t('common.close')} />}>
        {message}
      </Message>
    </div>)}
  </div>
}
