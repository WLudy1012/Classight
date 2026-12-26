import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth/store'
import { parseQuality, qualityChoices, readQualityPreference, saveQualityPreference } from '@/features/home/quality'
import { useSite } from '@/shared/site'
import { Field, LinkButton, Select, toast } from '@/shared/ui'

export function DisplayPage() {
  const userId = useAuth((state) => state.user?.id)
  return userId ? <DisplayPreference key={userId} userId={userId} /> : null
}

function DisplayPreference({ userId }: { userId: string }) {
  const { t } = useTranslation()
  const { data: site } = useSite()
  const [quality, setQuality] = useState(() => readQualityPreference(userId))
  const [error, setError] = useState('')
  const siteDefault = site?.appearance.particleQualityDefault
  const autoLabel = siteDefault
    ? t('console.qualityAutoWithDefault', { quality: t(`home.quality.${siteDefault}`) })
    : t('console.qualityAuto')

  return (
    <div className="account-panel">
      <section className="page__section form-stack form-narrow" aria-labelledby="display-title">
        <h2 id="display-title" className="page__h">{t('console.homeDisplay')}</h2>
        <Field label={t('home.qualityLabel')} hint={t('home.ultraNote')} error={error}>
          <Select value={quality ?? ''} onChange={(event) => {
            const choice = parseQuality(event.target.value)
            if (!saveQualityPreference(userId, choice)) {
              setError(t('console.qualitySaveError'))
              return
            }
            setError('')
            setQuality(choice)
            toast.success(t('common.saved'))
          }}>
            <option value="">{autoLabel}</option>
            {qualityChoices.map((tier) => <option key={tier} value={tier}>{t(`home.quality.${tier}`)}</option>)}
          </Select>
        </Field>
        <p className="small muted">{t('console.qualityScope')}</p>
        <div><LinkButton to="/" size="sm" iconRight="arrowRight">{t('console.backHome')}</LinkButton></div>
      </section>
    </div>
  )
}
