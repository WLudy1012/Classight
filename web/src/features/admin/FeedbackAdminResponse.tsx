import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { errorMessage, fieldErrors } from '@/shared/i18n'
import { isApiError } from '@/shared/api/errors'
import { Button, Field, Select, Textarea, toast } from '@/shared/ui'
import { feedbackApi, feedbackFields, feedbackStatuses, type FeedbackDetail, type FeedbackStatus, type FeedbackUpdate } from '@/features/feedback/api'
import { listKey, detailKey } from '@/features/feedback/FeedbackPage'

export function FeedbackAdminResponse({ value, userId, reload }: { value: FeedbackDetail; userId: string; reload: () => Promise<{ data?: FeedbackDetail; isSuccess: boolean }> }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<FeedbackUpdate>()
  const [reloading, setReloading] = useState(false)
  const changes = draft ?? { status: value.status, version: value.version, reply: '' }
  const mutation = useMutation({
    mutationFn: (input: FeedbackUpdate) => feedbackApi.update(value.id, input),
    onSuccess: (updated) => {
      queryClient.setQueryData(detailKey(userId, true, value.id), updated)
      void queryClient.invalidateQueries({ queryKey: listKey(userId, true) })
      void queryClient.invalidateQueries({ queryKey: listKey(userId, false) })
      void queryClient.invalidateQueries({ queryKey: detailKey(userId, false, value.id) })
      setDraft(undefined)
      toast.success(t('feedback.updated'))
    },
    onError: (error) => {
      if (isApiError(error) && error.status === 409) void reload()
    },
  })
  const stale = changes.version !== value.version
  const conflicted = isApiError(mutation.error) && mutation.error.status === 409
  const reply = changes.reply?.trim()
  const canSubmit = !stale && !conflicted && (changes.status !== value.status || !!reply)
  const errors = fieldErrors(mutation.error)
  return <form className="feedback__form feedback__response" onSubmit={(event) => {
    event.preventDefault()
    if (canSubmit && !mutation.isPending) mutation.mutate({ ...changes, reply: reply || undefined })
  }}>
    <h2 className="page__h">{t('feedback.handle')}</h2>
    <Field label={t('feedback.statusLabel')} error={errors.status}>
      <Select value={changes.status} disabled={mutation.isPending || reloading} onChange={(event) => setDraft({ ...changes, status: event.currentTarget.value as FeedbackStatus })}>
        {feedbackStatuses.map((status) => <option key={status} value={status}>{t(`feedback.statuses.${status}`)}</option>)}
      </Select>
    </Field>
    <Field label={t('feedback.replyLabel')} hint={t('feedback.replyHint')} error={errors.reply}>
      <Textarea value={changes.reply ?? ''} disabled={mutation.isPending || reloading} onChange={(event) => setDraft({ ...changes, reply: event.currentTarget.value })} rows={4} maxLength={feedbackFields.reply} invalid={!!errors.reply} />
    </Field>
    {(stale || conflicted) && <div className="feedback__conflict">
      <p role="alert" className="form-error">{t('feedback.changed')}</p>
      <Button size="sm" icon="refresh" loading={reloading} onClick={async () => {
        setReloading(true)
        const latest = await reload()
        setReloading(false)
        if (!latest.isSuccess || !latest.data) return
        mutation.reset()
        setDraft({ status: latest.data.status, version: latest.data.version, reply: changes.reply })
      }}>{t('feedback.reload')}</Button>
    </div>}
    {mutation.error && !conflicted && <p role="alert" className="form-error">{errorMessage(mutation.error)}</p>}
    <Button type="submit" variant="primary" loading={mutation.isPending} disabled={!canSubmit}>{t('common.save')}</Button>
  </form>
}
