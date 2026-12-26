import { useRef, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { isApiError, meApi } from '@/shared/api'
import { useUnsavedChanges } from '@/shared/hooks'
import { errorMessage, fieldErrors } from '@/shared/i18n'
import { useAuth } from '@/features/auth/store'
import { Avatar, Button, Field, Input, Textarea, toast } from '@/shared/ui'

export function ProfilePage({ embedded = false }: { embedded?: boolean } = {}) {
  const { t } = useTranslation()
  const { user, setUser } = useAuth()
  const qc = useQueryClient()
  const fileRef = useRef<HTMLInputElement>(null)
  const [displayName, setDisplayName] = useState(user?.displayName ?? '')
  const [username, setUsername] = useState(user?.username ?? '')
  const [realName, setRealName] = useState(user?.realName ?? '')
  const [email, setEmail] = useState(user?.email ?? '')
  const [bio, setBio] = useState(user?.bio ?? '')
  const [intro, setIntro] = useState(user?.roster?.intro ?? '')
  const [originalRoster, setOriginalRoster] = useState(user?.roster)
  const [version, setVersion] = useState(user?.version ?? 0)
  const [conflict, setConflict] = useState(false)
  const [busy, setBusy] = useState(false)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [fields, setFields] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const changed = !!user && (displayName !== user.displayName || username !== user.username || realName !== (user.realName ?? '')
    || email !== (user.email ?? '') || bio !== (user.bio ?? '') || intro !== (originalRoster?.intro ?? ''))
  useUnsavedChanges(changed)
  if (!user) return null

  const applyProfile = (profile: typeof user) => {
    setDisplayName(profile.displayName)
    setUsername(profile.username)
    setRealName(profile.realName ?? '')
    setEmail(profile.email ?? '')
    setBio(profile.bio ?? '')
    setVersion(profile.version)
    setOriginalRoster(profile.roster)
    setIntro(profile.roster?.intro ?? '')
    setFields({})
    setError('')
    setConflict(false)
  }

  const refresh = async () => {
    const fresh = await meApi.profile()
    setUser(fresh)
    setVersion(fresh.version)
    if (originalRoster?.intro === fresh.roster?.intro) setOriginalRoster(fresh.roster)
    void qc.invalidateQueries({ queryKey: ['me'] })
    return fresh
  }

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || avatarBusy || conflict) return
    setBusy(true)
    setError('')
    setFields({})
    setConflict(false)
    try {
      const updated = await meApi.updateProfile({ username, displayName, realName, email, bio, version, roster: originalRoster && intro !== (originalRoster.intro ?? '') ? { version: originalRoster.version, intro } : undefined })
      setUser(updated)
      applyProfile(updated)
      void qc.invalidateQueries({ queryKey: ['me'] })
      void qc.invalidateQueries({ queryKey: ['class'] })
      void qc.invalidateQueries({ queryKey: ['personal-space'] })
      void qc.invalidateQueries({ queryKey: ['admin', 'members'] })
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
      toast.success(t('common.saved'))
    } catch (err) {
      setError(errorMessage(err))
      setFields(fieldErrors(err))
      setConflict(isApiError(err) && err.code === 'resource.version_mismatch')
    } finally {
      setBusy(false)
    }
  }

  const reload = async () => {
    try {
      applyProfile(await refresh())
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const upload = async (file: File | undefined) => {
    if (!file || busy || avatarBusy) return
    if ((file.type && !file.type.startsWith('image/')) || !file.size || file.size > 5 * 1024 * 1024) {
      toast.error(t('console.avatarInvalid'))
      if (fileRef.current) fileRef.current.value = ''
      return
    }
    setAvatarBusy(true)
    try {
      await meApi.uploadAvatar(file, version)
      await refresh()
      toast.success(t('common.saved'))
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setAvatarBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const removeAvatar = async () => {
    setAvatarBusy(true)
    try {
      await meApi.deleteAvatar(version)
      await refresh()
      toast.success(t('common.saved'))
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setAvatarBusy(false)
    }
  }

  return (
    <div className={embedded ? 'account-panel' : 'page'}>
      {!embedded && <h1 className="page__title">{t('console.profileTitle')}</h1>}

      <section className="page__section account-avatar" aria-labelledby="p-avatar">
        <h2 id="p-avatar" className="page__h">
          {t('console.avatar')}
        </h2>
        <div className="rowline">
          <Avatar name={user.displayName} src={user.avatarUrl} size={64} />
          <div className="stack-sm">
            <div className="row-gap">
              <Button size="sm" icon="image" disabled={busy} loading={avatarBusy} onClick={() => fileRef.current?.click()}>
                {t('console.avatarUpload')}
              </Button>
              {user.avatarUrl && (
                <Button size="sm" variant="ghost" onClick={() => void removeAvatar()} disabled={avatarBusy || busy}>
                  {t('console.avatarRemove')}
                </Button>
              )}
            </div>
            <span className="muted small">{t('console.avatarNote', { mb: 5 })}</span>
          </div>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => void upload(e.target.files?.[0])} />
        </div>
      </section>

      <form className="page__section account-profile" onSubmit={save} noValidate>
        {error && (
          <div className="form-error account-profile__wide row-gap" role="alert">
            {error}
            {conflict && <Button size="sm" onClick={() => void reload()}>{t('admin.members.reloadProfile')}</Button>}
          </div>
        )}
        <Field label={t('admin.users.username')} hint={<>{t('console.usernameHint')}<br />{t('console.spaceAddress')} <bdi className="num">/spaces/{username.trim() || '…'}</bdi></>} error={fields.username}>
          <Input readOnly={busy} value={username} onChange={(e) => setUsername(e.target.value)} invalid={!!fields.username} autoComplete="username" maxLength={64} required />
        </Field>
        <Field label={t('console.email')} error={fields.email}>
          <Input readOnly={busy} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label={t('console.displayName')} error={fields.displayName}>
          <Input readOnly={busy} value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={100} autoComplete="nickname" invalid={!!fields.displayName} required />
        </Field>
        <Field label={t('admin.users.realName')} error={fields.realName}>
          <Input readOnly={busy} value={realName} onChange={(e) => setRealName(e.target.value)} maxLength={100} autoComplete="name" />
        </Field>
        <Field className="account-profile__wide" label={t('console.bio')} error={fields.bio}>
          <Textarea readOnly={busy} value={bio} onChange={(e) => setBio(e.target.value)} maxLength={2000} />
        </Field>
        {user.roster && <>
          <Field className="account-profile__wide" error={fields.intro ?? fields['roster.intro']} label={t('admin.members.directoryIntro')} hint={t(user.roster.listed ? 'admin.members.listed' : 'admin.members.privateRecord')}>
            <Textarea readOnly={busy} value={intro} onChange={e => setIntro(e.target.value)} maxLength={2000} />
          </Field>
          {(user.roster.title || user.roster.joinedOn) && <dl className="row-gap muted small account-profile__wide">
            {user.roster.title && <><dt>{t('admin.members.role')}</dt><dd>{user.roster.title}</dd></>}
            {user.roster.joinedOn && <><dt>{t('admin.members.joinedOn')}</dt><dd>{user.roster.joinedOn}</dd></>}
          </dl>}
        </>}
        <div className="account-profile__wide row-gap">
          <Button type="submit" variant="primary" loading={busy} disabled={avatarBusy || conflict}>
            {busy ? t('common.saving') : t('common.save')}
          </Button>
          {changed && !conflict && <Button disabled={busy || avatarBusy} onClick={() => applyProfile(user)}>{t('console.restore')}</Button>}
        </div>
      </form>
    </div>
  )
}
