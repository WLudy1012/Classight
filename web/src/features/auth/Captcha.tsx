import { useCallback, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { get } from '@/shared/api/client'
import { pluginComponent } from '@/shared/plugin-client'
import { Button } from '@/shared/ui'

export type CaptchaProof = { token: string; randstr?: string }
export type Config = { enabled: boolean; provider?: 'cloudflare' | 'aliyun' | 'tencent'; siteKey?: string; sceneId?: string; region?: string }

async function getConfig() {
  const config = await get<Config>('/auth/captcha')
  if (typeof config?.enabled !== 'boolean') throw new Error('Invalid verification settings')
  return config
}

export function useCaptcha(enabled = true) {
  const query = useQuery({ queryKey: ['auth', 'captcha'], queryFn: getConfig, enabled, retry: false, staleTime: 30_000 })
  const [result, setResult] = useState<{ config: Config; proof: CaptchaProof }>()
  const config = query.data
  const setProof = useCallback((proof: CaptchaProof | undefined) => {
    setResult(config?.enabled && proof?.token ? { config, proof } : undefined)
  }, [config])
  const proof = result && result.config === config ? result.proof : undefined
  const [generation, setGeneration] = useState(0)
  const reset = () => { setProof(undefined); setGeneration((n) => n + 1) }
  const ready = enabled && query.isSuccess && (config?.enabled === false || !!proof)
  return { config, ready, failed: query.isError, retry: query.refetch, proof, setProof, generation, reset }
}

export const CaptchaWidget = pluginComponent<{ config: Config; onProof: (proof: CaptchaProof | undefined) => void }>('captcha', 'CaptchaWidget')

export function CaptchaField({ captcha }: { captcha: ReturnType<typeof useCaptcha> }) {
  const { t } = useTranslation()
  if (captcha.failed) return <div className="form-error auth__retry" role="alert">
    <span>{t('errors.captcha.unavailable')}</span>
    <Button size="sm" onClick={() => { captcha.reset(); void captcha.retry() }}>{t('common.retry')}</Button>
  </div>
  return captcha.config?.enabled ? <CaptchaWidget key={captcha.generation} config={captcha.config} onProof={captcha.setProof} /> : null
}
