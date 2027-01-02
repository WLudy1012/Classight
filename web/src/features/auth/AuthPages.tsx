import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { PageShell } from '@/app/PageShell'
import { useDocumentTitle } from '@/shared/hooks'
import { errorMessage, fieldErrors } from '@/shared/i18n'
import { useClassName, useSiteAccess } from '@/shared/site'
import { Badge, Button, Field, Input, LinkButton, Spinner } from '@/shared/ui'
import { useAuth } from './store'
import { adminPath, loginDestination } from './destination'
import { Card } from 'tdesign-react'
import { CaptchaField, useCaptcha } from './Captcha'
import { authApi, type RegistrationApplicationStatus } from '@/shared/api'
import './auth.css'

function useDestination() {
  const loc = useLocation()
  return loginDestination(loc.search, (loc.state as { from?: unknown } | null)?.from, window.location.origin)
}

function SignedIn({ to }: { to: string }) {
  const admin = adminPath.test(to)
  useEffect(() => { if (admin) window.location.replace(to) }, [admin, to])
  return admin ? null : <Navigate to={to} replace />
}

export function LoginPage() {
  const { t } = useTranslation()
  const site = useSiteAccess().data
  const name = useClassName(site)
  useDocumentTitle(`${t('auth.login')} · ${name}`)
  const { status, login } = useAuth()
  const to = useDestination()
  const [account, setAccount] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [fields, setFields] = useState<Record<string, string>>({})
  const captcha = useCaptcha()
  const ready = !!account.trim() && !!password && captcha.ready && !busy

  if (status === 'authenticated') return <SignedIn to={to} />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!ready) return
    setBusy(true)
    setError('')
    setFields({})
    try {
      await login({ account: account.trim(), password, captcha: captcha.proof })
    } catch (err) {
      setError(errorMessage(err))
      setFields(fieldErrors(err))
      captcha.reset()
    } finally {
      setBusy(false)
    }
  }

  return (
    <PageShell back>
      <main className="auth">
        <Card className="auth__card"><form className="auth__panel" onSubmit={submit} noValidate>
          <div>
            <h1 className="auth__title">{t('auth.loginTitle', { name })}</h1>
            <p className="auth__sub">{t(to === '/center' ? 'auth.loginSub' : 'auth.loginReturn')}</p>
          </div>
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          <Field label={t('auth.account')} error={fields.account}>
            <Input
              autoFocus
              autoComplete="username"
              value={account}
              onChange={(e) => setAccount(e.target.value)}
              invalid={!!fields.account}
              required
            />
          </Field>
          <Field label={t('auth.password')} error={fields.password}>
            <Input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              invalid={!!fields.password}
              required
            />
          </Field>
          <CaptchaField captcha={captcha} />
          <Button type="submit" variant="primary" size="lg" loading={busy} disabled={!ready}>
            {busy ? t('auth.submitting') : t('auth.submit')}
          </Button>
          {(site?.registrationMode === 'invite' || site?.registrationMode === 'apply') && <p className="auth__alt">
            {t('auth.noAccount')} <Link to={adminPath.test(to) ? `/register?returnTo=${encodeURIComponent(to)}` : "/register"} state={{ from: to }}>{t(site.registrationMode === 'apply' ? 'auth.toApply' : 'auth.toRegister')}</Link>
          </p>}
          {import.meta.env.VITE_API_MODE !== 'http' && <p className="auth__demo">{t('auth.demoHint')}</p>}
        </form></Card>
      </main>
    </PageShell>
  )
}

export function RegisterPage() {
  const { t } = useTranslation()
  const settings = useSiteAccess()
  const site = settings.data
  const name = useClassName(site)
  useDocumentTitle(`${t('auth.registerTitle', { name })}`)
  const { status, register } = useAuth()
  const to = useDestination()
  const [f, setF] = useState({ inviteCode: '', username: '', displayName: '', realName: '', email: '', password: '', confirmPassword: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [fields, setFields] = useState<Record<string, string>>({})
  const isApply = site?.registrationMode === 'apply'
  const open = site?.registrationMode === 'invite' || isApply
  const captcha = useCaptcha(open)
  const mismatch = isApply && f.confirmPassword.length > 0 && f.confirmPassword !== f.password
  const ready = !!f.username.trim() && !!f.displayName.trim() && !!f.password && (isApply ? !!f.confirmPassword && !mismatch : !!f.inviteCode.trim()) && captcha.ready && !busy
  const loginUrl = adminPath.test(to) ? `/login?returnTo=${encodeURIComponent(to)}` : '/login'
  const applicationKey = 'classight.registrationApplicationId'
  const [applicationId, setApplicationId] = useState(() => {
    try { return localStorage.getItem(applicationKey) ?? '' } catch { return '' }
  })
  const [application, setApplication] = useState<RegistrationApplicationStatus | null>(null)
  const [statusBusy, setStatusBusy] = useState(false)
  const [statusError, setStatusError] = useState('')
  const [statusReload, setStatusReload] = useState(0)

  useEffect(() => {
    if (!isApply || !applicationId) { setApplication(null); return }
    let alive = true
    setStatusBusy(true)
    setStatusError('')
    authApi.registrationApplication(applicationId).then((result) => {
      if (alive) setApplication(result)
    }).catch((err) => {
      if (alive) setStatusError(errorMessage(err))
    }).finally(() => {
      if (alive) setStatusBusy(false)
    })
    return () => { alive = false }
  }, [isApply, applicationId, statusReload])

  const resetApplication = () => {
    try { localStorage.removeItem(applicationKey) } catch { /* storage unavailable */ }
    setApplicationId('')
    setApplication(null)
    setStatusError('')
    setFields({})
    setError('')
  }

  if (status === 'authenticated') return <SignedIn to={to} />
  if (!open) return <PageShell back>
    <main className="auth">
      <Card className="auth__card"><div className="auth__panel">
        <h1 className="auth__title">{t('auth.registerTitle', { name })}</h1>
        {settings.isPending ? <Spinner label={t('common.loading')} /> : settings.isError && !site ? (
          <div className="form-error auth__retry" role="alert">
            <span>{t('common.error')}</span>
            <Button size="sm" onClick={() => void settings.refetch()}>{t('common.retry')}</Button>
          </div>
        ) : <p className="muted">{t('auth.closed')}</p>}
        <LinkButton to={loginUrl} state={{ from: to }} variant="primary" size="lg">{t('auth.toLogin')}</LinkButton>
      </div></Card>
    </main>
  </PageShell>

  if (isApply && applicationId) {
    const tone = application?.status === 'approved' ? 'success' : application?.status === 'rejected' ? 'danger' : undefined
    return (
      <PageShell back>
        <main className="auth">
          <Card className="auth__card"><div className="auth__panel">
            <div>
              <h1 className="auth__title">{t('auth.applicationTitle', { name })}</h1>
              <p className="auth__sub">{t('auth.applicationSub')}</p>
            </div>
            {statusError && (
              <div className="form-error" role="alert">{statusError}</div>
            )}
            {application && (
              <div className="application-status">
                <div className="application-status__head">
                  <Badge tone={tone}>{t(`auth.applicationState.${application.status}`)}</Badge>
                  <span className="muted">{application.username}</span>
                </div>
                {application.status === 'pending' && <p>{t('auth.applicationPending', { name: application.displayName })}</p>}
                {application.status === 'approved' && <p>{t('auth.applicationApproved', { name: application.displayName })}</p>}
                {application.status === 'rejected' && (
                  <>
                    <p>{t('auth.applicationRejected')}</p>
                    {application.reviewNote && <p className="muted">{t('auth.reviewNote')}：{application.reviewNote}</p>}
                  </>
                )}
                <p className="muted small">{t('auth.applicationSubmittedAt', { time: new Date(application.createdAt).toLocaleString() })}</p>
              </div>
            )}
            {statusBusy && !application && <Spinner label={t('common.loading')} />}
            <div className="application-status__actions">
              {application?.status === 'approved' ? (
                <LinkButton to={loginUrl} state={{ from: to }} variant="primary" size="lg">{t('auth.toLogin')}</LinkButton>
              ) : application?.status === 'rejected' ? (
                <Button variant="primary" size="lg" onClick={resetApplication}>{t('auth.applyAgain')}</Button>
              ) : (
                <LinkButton to={loginUrl} state={{ from: to }} variant="primary" size="lg">{t('auth.toLogin')}</LinkButton>
              )}
              <Button variant="ghost" loading={statusBusy} onClick={() => setStatusReload((value) => value + 1)}>{t('common.refresh')}</Button>
              {application?.status !== 'rejected' && <Button variant="ghost" onClick={resetApplication}>{t('auth.applyAgain')}</Button>}
            </div>
            <p className="auth__alt"><Link to={loginUrl} state={{ from: to }}>{t('auth.toLogin')}</Link></p>
          </div></Card>
        </main>
      </PageShell>
    )
  }

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((s) => ({ ...s, [k]: e.target.value }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!ready) return
    setBusy(true)
    setError('')
    setFields({})
    try {
      if (isApply) {
        if (f.confirmPassword !== f.password) return
        const result = await authApi.submitRegistrationApplication({
          username: f.username.trim(),
          displayName: f.displayName.trim(),
          realName: f.realName.trim() || undefined,
          password: f.password,
          email: f.email.trim() || undefined,
          captcha: captcha.proof,
        })
        try { localStorage.setItem(applicationKey, result.id) } catch { /* storage unavailable */ }
        setApplicationId(result.id)
        setApplication(null)
        setF({ inviteCode: '', username: '', displayName: '', realName: '', email: '', password: '', confirmPassword: '' })
        captcha.reset()
      } else {
        await register({
          inviteCode: f.inviteCode.trim(),
          username: f.username.trim(),
          displayName: f.displayName.trim(),
          realName: f.realName.trim() || undefined,
          password: f.password,
          email: f.email.trim() || undefined,
          captcha: captcha.proof,
        })
      }
    } catch (err) {
      setError(errorMessage(err))
      setFields(fieldErrors(err))
      captcha.reset()
    } finally {
      setBusy(false)
    }
  }

  return (
    <PageShell back>
      <main className="auth">
        <Card className="auth__card"><form className="auth__panel" onSubmit={submit} noValidate>
          <div>
            <h1 className="auth__title">{t('auth.registerTitle', { name })}</h1>
            <p className="auth__sub">{t(isApply ? 'auth.registerSubApply' : 'auth.registerSub')}</p>
          </div>
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          <fieldset className="auth__set" disabled={busy}>
            {!isApply && (
              <Field label={t('auth.inviteCode')} error={fields.inviteCode}>
                <Input autoFocus value={f.inviteCode} onChange={set('inviteCode')} invalid={!!fields.inviteCode} required />
              </Field>
            )}
            <Field label={t('auth.username')} error={fields.username}>
              <Input autoFocus={isApply} autoComplete="username" value={f.username} onChange={set('username')} invalid={!!fields.username} required />
            </Field>
            <Field label={t('auth.displayName')} error={fields.displayName}>
              <Input value={f.displayName} onChange={set('displayName')} invalid={!!fields.displayName} required />
            </Field>
            <Field label={t('auth.realName')} error={fields.realName}>
              <Input value={f.realName} onChange={set('realName')} maxLength={100} autoComplete="name" />
            </Field>
            <Field label={t('auth.email')} error={fields.email}>
              <Input type="email" autoComplete="email" value={f.email} onChange={set('email')} />
            </Field>
            <Field label={t('auth.newPassword')} hint={isApply ? t('auth.passwordHint') : undefined} error={fields.password}>
              <Input
                type="password"
                autoComplete="new-password"
                value={f.password}
                onChange={set('password')}
                invalid={!!fields.password}
                required
              />
            </Field>
            {isApply && (
              <Field label={t('auth.confirmPassword')} error={fields.confirmPassword ?? (mismatch ? t('auth.passwordMismatch') : undefined)}>
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={f.confirmPassword}
                  onChange={set('confirmPassword')}
                  invalid={!!fields.confirmPassword || mismatch}
                  required
                />
              </Field>
            )}
          </fieldset>
          <CaptchaField captcha={captcha} />
          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={busy}
            disabled={!ready}
          >
            {t(isApply ? 'auth.applySubmit' : 'auth.registerSubmit')}
          </Button>
          <p className="auth__alt">
            {t('auth.haveAccount')} <Link to={loginUrl} state={{ from: to }}>{t('auth.toLogin')}</Link>
          </p>
        </form></Card>
      </main>
    </PageShell>
  )
}
