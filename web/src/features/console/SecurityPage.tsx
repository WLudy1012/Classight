import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { PersonalTokensPanel } from './PersonalTokens'
import { sessionDevice } from './session-device'
import { authApi } from '@/shared/api'
import { errorMessage, fieldErrors, formatDate } from '@/shared/i18n'
import { useAuth } from '@/features/auth/store'
import { Badge, Button, ConfirmDialog, Field, Input, Skeleton, toast } from '@/shared/ui'

function PasswordForm() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const user = useAuth((s) => s.user)
  const setUser = useAuth((s) => s.setUser)
  const required = user?.passwordChangeRequired === true
  const [cur, setCur] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [fields, setFields] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const m = useMutation({
    mutationFn: () => authApi.changePassword({ currentPassword: required ? undefined : cur, newPassword: next }),
    onSuccess: async () => {
      toast.success(t('console.passwordChanged'))
      setCur('')
      setNext('')
      setAgain('')
      try { setUser(await authApi.me()) } catch { /* the next refresh will update the flag */ }
      void qc.invalidateQueries({ queryKey: ['auth', 'sessions'] })
    },
    onError: (err) => {
      setError(errorMessage(err))
      setFields(fieldErrors(err))
    },
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (m.isPending || (!required && !cur) || !next || !again) return
    setError('')
    setFields({})
    if (next !== again) {
      setFields({ again: t('console.mismatch') })
      return
    }
    m.mutate()
  }

  return (
    <form className="form-stack form-narrow" onSubmit={submit} noValidate>
      <input name="username" autoComplete="username" value={user?.username ?? ''} readOnly hidden />
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      {required && <p role="status" className="readonly-note">{t('console.passwordChangeRequired')}</p>}
      {!required && <Field label={t('console.currentPassword')} error={fields.currentPassword}>
        <Input type="password" readOnly={m.isPending} autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} invalid={!!fields.currentPassword} />
      </Field>}
      <Field label={t('console.newPassword')} error={fields.newPassword}>
        <Input type="password" readOnly={m.isPending} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} invalid={!!fields.newPassword} />
      </Field>
      <Field label={t('console.confirmPassword')} error={fields.again}>
        <Input type="password" readOnly={m.isPending} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} invalid={!!fields.again} />
      </Field>
      <div>
        <Button type="submit" variant="primary" loading={m.isPending} disabled={(!required && !cur) || !next || !again}>
          {required ? t('console.setPassword') : t('console.changePassword')}
        </Button>
      </div>
    </form>
  )
}

export function SecurityPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const nav = useNavigate()
  const user = useAuth((s) => s.user)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const sessions = useQuery({ queryKey: ['auth', 'sessions'], queryFn: authApi.sessions })
  const revoke = useMutation({
    mutationFn: (id: string) => authApi.revokeSession(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['auth', 'sessions'] }),
    onError: (e) => toast.error(errorMessage(e)),
  })
  const all = useMutation({
    mutationFn: authApi.logoutAll,
    onSuccess: async () => {
      await useAuth.getState().logout().catch(() => {})
      nav('/login', { replace: true })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <div className={embedded ? 'account-panel account-security' : 'page account-security'}>
      {!embedded && <h1 className="page__title">{t('console.securityTitle')}</h1>}

      <section className="page__section" aria-labelledby="s-pw">
        <h2 id="s-pw" className="page__h">
          {user?.passwordChangeRequired ? t('console.setPassword') : t('console.changePassword')}
        </h2>
        <PasswordForm />
      </section>

      {!user?.passwordChangeRequired && <PersonalTokensPanel />}
      <section className="page__section" aria-labelledby="s-ses">
        <div className="row-between">
          <h2 id="s-ses" className="page__h">
            {t('console.sessions')}
          </h2>
          <Button size="sm" variant="danger" loading={all.isPending} onClick={() => setConfirmLogout(true)}>
            {t('console.logoutAll')}
          </Button>
        </div>
        {sessions.isPending ? (
          <Skeleton h={64} />
        ) : sessions.isError ? (
          <div className="form-error row-gap" role="alert">{errorMessage(sessions.error)}
            <Button size="sm" onClick={() => void sessions.refetch()}>{t('common.retry')}</Button>
          </div>
        ) : (
          <ul className="sessions">
            {sessions.data.map((s) => {
              const name = sessionDevice(s.device) || t('console.unknownDevice')
              const time = formatDate(s.createdAt, { dateStyle: 'medium', timeStyle: 'short' })
              return <li key={s.id}>
                <div className="session-info">
                  <div className="session-info__title">
                    <strong>{name}</strong>
                    {s.current && <Badge tone="solid">{t('console.thisDevice')}</Badge>}
                  </div>
                  <span className="muted small num">{s.ip} · {t('console.signedIn', { time })}</span>
                  <details>
                    <summary>{t('console.deviceDetails')}</summary>
                    <div className="session-info__details">
                      <span className="num">{t('console.lastActive', { time: formatDate(s.lastSeenAt, { dateStyle: 'medium', timeStyle: 'short' }) })}</span>
                      {s.device && <code>{s.device}</code>}
                    </div>
                  </details>
                </div>
                {!s.current && (
                  <Button size="sm" variant="secondary" aria-label={t('console.revokeDevice', { name, time })} onClick={() => revoke.mutate(s.id)} loading={revoke.isPending && revoke.variables === s.id}>
                    {t('console.revoke')}
                  </Button>
                )}
              </li>
            })}
          </ul>
        )}
      </section>
      <ConfirmDialog open={confirmLogout} title={t('console.logoutAll')} body={t('console.logoutAllConfirm')}
        danger loading={all.isPending} onConfirm={() => { if (!all.isPending) all.mutate() }}
        onClose={() => { if (!all.isPending) setConfirmLogout(false) }} />
    </div>
  )
}
