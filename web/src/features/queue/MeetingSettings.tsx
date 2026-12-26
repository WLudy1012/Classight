import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { adminApi, type SpeechSettings } from '@/shared/api'
import { errorMessage } from '@/shared/i18n'
import { Button, Field, Input, Spinner, StateView, Switch, toast } from '@/shared/ui'

export function MeetingSettings({ readOnly }: { readOnly: boolean }) {
  const { t } = useTranslation()
  const query = useQuery({ queryKey: ['admin', 'settings', 'speech'], queryFn: () => adminApi.settingsGroup('speech') })
  if (query.isPending) return <Spinner />
  if (!query.data) return <StateView title={errorMessage(query.error)} icon="alert" action={<Button onClick={() => void query.refetch()}>{t('common.retry')}</Button>} />
  return <MeetingSettingsForm key={query.data.version} initial={query.data.values} version={query.data.version} readOnly={readOnly} />
}

function MeetingSettingsForm({ initial, version, readOnly }: { initial: SpeechSettings; version: number; readOnly: boolean }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [v, setV] = useState(initial)
  const save = useMutation({
    mutationFn: () => adminApi.saveSettings('speech', v, version),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['admin', 'settings', 'speech'] }); toast.success(t('common.saved')) },
  })
  const num = (k: 'defaultSlotMinutes' | 'maxTeamSize' | 'maxCoursewareMb') => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: Number(e.target.value) })
  return <form onSubmit={e => { e.preventDefault(); save.mutate() }}>
    <fieldset className="form-stack" disabled={readOnly || save.isPending}>
        <div className="grid-2">
          <Field label={t('admin.speech.slot')}>
            <Input type="number" min={1} max={60} value={v.defaultSlotMinutes} onChange={num('defaultSlotMinutes')} />
          </Field>
          <Field label={t('admin.speech.maxTeam')}>
            <Input type="number" min={2} max={20} value={v.maxTeamSize} onChange={num('maxTeamSize')} disabled={!v.allowTeams} />
          </Field>
        </div>
        <Switch label={t('admin.speech.allowTeams')} checked={v.allowTeams} onChange={(e) => setV({ ...v, allowTeams: e.target.checked })} />
        <Field label={`${t('queue.courseware')} (MB)`}>
          <Input type="number" min={1} max={200} value={v.maxCoursewareMb} onChange={num('maxCoursewareMb')} style={{ width: 140 }} />
        </Field>
      {save.error && <p role="alert">{errorMessage(save.error)}</p>}
      {!readOnly && <Button type="submit" loading={save.isPending}>{t('common.save')}</Button>}
    </fieldset>
  </form>
}
