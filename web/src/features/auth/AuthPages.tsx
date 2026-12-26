import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { PageShell } from '@/app/PageShell'
import { useDocumentTitle } from '@/shared/hooks'
import { errorMessage, fieldErrors } from '@/shared/i18n'
import { useClassName, useSiteAccess } from '@/shared/site'
import { Button, Field, Input, LinkButton, Spinner } from '@/shared/ui'
import { useAuth } from './store'
import { adminPath, loginDestination } from './destination'
import { Card } from 'tdesign-react'
import { CaptchaField, useCaptcha } from './Captcha'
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
          {site?.registrationMode === 'invite' && <p className="auth__alt">
            {t('auth.noAccount')} <Link to={adminPath.test(to) ? `/register?returnTo=${encodeURIComponent(to)}` : "/register"} state={{ from: to }}>{t('auth.toRegister')}</Link>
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
  const [f, setF] = useState({ inviteCode: '', username: '', displayName: '', realName: '', email: '', password: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [fields, setFields] = useState<Record<string, string>>({})
  const open = site?.registrationMode === 'invite'
  const captcha = useCaptcha(open)
  const ready = !!f.inviteCode.trim() && !!f.username.trim() && !!f.displayName.trim() && !!f.password && captcha.ready && !busy
  const loginUrl = adminPath.test(to) ? `/login?returnTo=${encodeURIComponent(to)}` : '/login'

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
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((s) => ({ ...s, [k]: e.target.value }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!ready) return
    setBusy(true)
    setError('')
    setFields({})
    try {
      await register({
        inviteCode: f.inviteCode.trim(),
        username: f.username.trim(),
        displayName: f.displayName.trim(),
        realName: f.realName.trim() || undefined,
        password: f.password,
        email: f.email.trim() || undefined,
        captcha: captcha.proof,
      })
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
            <p className="auth__sub">{t('auth.registerSub')}</p>
          </div>
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          <fieldset className="auth__set" disabled={busy}>
            <Field label={t('auth.inviteCode')} error={fields.inviteCode}>
              <Input autoFocus value={f.inviteCode} onChange={set('inviteCode')} invalid={!!fields.inviteCode} required />
            </Field>
            <Field label={t('auth.username')} error={fields.username}>
              <Input autoComplete="username" value={f.username} onChange={set('username')} invalid={!!fields.username} required />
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
            <Field label={t('auth.newPassword')} error={fields.password}>
              <Input
                type="password"
                autoComplete="new-password"
                value={f.password}
                onChange={set('password')}
                invalid={!!fields.password}
                required
              />
            </Field>
          </fieldset>
          <CaptchaField captcha={captcha} />
          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={busy}
            disabled={!ready}
          >
            {t('auth.registerSubmit')}
          </Button>
          <p className="auth__alt">
            {t('auth.haveAccount')} <Link to={loginUrl} state={{ from: to }}>{t('auth.toLogin')}</Link>
          </p>
        </form></Card>
      </main>
    </PageShell>
  )
}
