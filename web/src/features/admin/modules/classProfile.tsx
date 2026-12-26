import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { adminApi, classApi, isApiError, type ClassProfile } from '@/shared/api'
import { CoverImage, validCoverUrl } from '@/shared/CoverImage'
import { useDebounced, useUnsavedChanges } from '@/shared/hooks'
import { errorMessage, fieldErrors, formatDate } from '@/shared/i18n'
import { Button, Field, Input, Textarea, toast } from '@/shared/ui'
import { PageHeader, QueryBoundary } from '../common'

type Values = Pick<ClassProfile, 'motto' | 'intro' | 'foundedOn' | 'coverUrl' | 'version'>

function values(profile: ClassProfile) {
  return { motto: profile.motto, intro: profile.intro, foundedOn: profile.foundedOn.slice(0, 10), coverUrl: profile.coverUrl ?? '', version: profile.version }
}

export default function ClassProfileAdmin() {
  const { t, i18n } = useTranslation()
  const en = i18n.language.startsWith('en')
  const qc = useQueryClient()
  const key = ['class', 'profile', i18n.language]
  const q = useQuery({ queryKey: key, queryFn: classApi.profile })
  const [draft, setDraft] = useState<Values | null>(null)
  const [fields, setFields] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const saved = q.data && values(q.data)
  const form = draft ?? saved
  const changed = !!draft && !!saved && (['intro', 'motto', 'foundedOn', 'coverUrl'] as const).some(field => draft[field] !== saved[field])
  const cover = useDebounced(form?.coverUrl, 400)
  useUnsavedChanges(changed)

  const save = useMutation({
    mutationFn: (data: Values) => adminApi.updateClassProfile(data),
    onSuccess: (profile) => {
      qc.setQueryData(key, profile)
      setDraft(null)
      toast.success(t('admin.classProfile.saved'))
      void qc.invalidateQueries({ queryKey: ['class'] })
    },
    onError: (e) => { setError(errorMessage(e)); setFields(fieldErrors(e)) },
  })

  function reset() {
    setError('')
    setFields({})
    setDraft(null)
    if (isApiError(save.error) && save.error.status === 409) void q.refetch()
    save.reset()
  }
  function edit(field: Exclude<keyof Values, 'version'>, value: string) {
    if (!form) return
    setDraft({ ...form, [field]: value })
    setFields(prev => ({ ...prev, [field]: '' }))
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    if (!form || !changed || save.isPending) return
    const issues: Record<string, string> = {}
    if (!form.motto.trim()) issues.motto = t('errors.required')
    if (!form.foundedOn) issues.foundedOn = t('errors.required')
    if (!validCoverUrl(form.coverUrl ?? '')) issues.coverUrl = t('info.invalidCover')
    setError('')
    setFields(issues)
    if (!Object.keys(issues).length) save.mutate({ ...form, motto: form.motto.trim(), coverUrl: form.coverUrl?.trim() || undefined })
  }
  return <div className="page">
    <PageHeader title={t('admin.classProfile.title')} sub={t('admin.classProfile.nameNote')} />
    <QueryBoundary pending={q.isPending} error={q.error} onRetry={() => void q.refetch()} rows={4}>
      {form && <div className="profile-layout">
        <form className="admin-form" onSubmit={submit} noValidate>
          {error && <div className="form-error" role="alert">{error}</div>}
          <fieldset className="admin-form__section" disabled={save.isPending}>
            <Field label={t('admin.classProfile.motto')} error={fields.motto}>
              <Input required value={form.motto} maxLength={500} onChange={e => edit('motto', e.target.value)} />
            </Field>
            <Field label={t('admin.classProfile.intro')} error={fields.intro}>
              <Textarea rows={6} maxLength={100000} value={form.intro} onChange={e => edit('intro', e.target.value)} />
            </Field>
            <Field label={t('admin.classProfile.foundedOn')} error={fields.foundedOn}>
              <Input type="date" required value={form.foundedOn} onChange={e => edit('foundedOn', e.target.value)} />
            </Field>
            <Field label={t('info.cover')} hint={t('info.coverHint')} error={fields.coverUrl}>
              <Input inputMode="url" maxLength={2048} value={form.coverUrl} onChange={e => edit('coverUrl', e.target.value)} />
            </Field>
          </fieldset>
          <div className="admin-form__actions">
            <Button type="submit" variant="primary" disabled={!changed} loading={save.isPending}>
              {save.isPending ? t('common.saving') : t('common.save')}
            </Button>
            {changed && <Button type="button" variant="ghost" disabled={save.isPending} onClick={reset}>
              {isApiError(save.error) && save.error.status === 409 ? t('admin.members.reloadProfile') : en ? 'Undo changes' : '撤销更改'}
            </Button>}
          </div>
        </form>
        <section className="profile-preview">
          <div className="row-between">
            <h2>{en ? 'Class preview' : '班级预览'}</h2>
            <a href="/class" target="_blank" rel="noopener noreferrer">{en ? 'View class page' : '查看班级页'}</a>
          </div>
          <div className="profile-preview__card">
            <p className="muted small">{q.data?.name}</p>
            <h3>{form.motto.trim() || q.data?.name || t('info.title')}</h3>
            {form.foundedOn && <p className="muted small">{t('info.founded', { date: formatDate(form.foundedOn, { year: 'numeric', month: 'long' }) })}</p>}
            <CoverImage className="profile-preview__cover" url={cover} fallback={t('info.unavailableCover')} />
            {form.intro && <p className="profile-preview__intro">{form.intro}</p>}
          </div>
        </section>
      </div>}
    </QueryBoundary>
  </div>
}
