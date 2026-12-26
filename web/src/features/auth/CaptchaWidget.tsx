import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/shared/ui'
import type { CaptchaProof, Config } from './Captcha'

type Turnstile = { render: (element: HTMLElement, options: Record<string, unknown>) => string; remove: (id: string) => void }
type TencentInstance = { show: () => void }
type CaptchaWindow = Window & {
  turnstile?: Turnstile
  TencentCaptcha?: new (appId: string, callback: (result: { ret: number; ticket?: string; randstr?: string }) => void) => TencentInstance
  AliyunCaptchaConfig?: { region: string; prefix: string }
  initAliyunCaptcha?: (options: Record<string, unknown>) => void
}
const scripts = new Map<string, Promise<void>>()
function loadScript(src: string) {
  if (!scripts.has(src)) scripts.set(src, new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = src
    script.async = true
    const timeout = window.setTimeout(fail, 20_000)
    function fail() {
      window.clearTimeout(timeout)
      script.onload = script.onerror = null
      scripts.delete(src)
      script.remove()
      reject(new Error('captcha script unavailable'))
    }
    script.onload = () => { window.clearTimeout(timeout); script.onerror = null; resolve() }
    script.onerror = fail
    document.head.appendChild(script)
  }))
  return scripts.get(src)!
}

type WidgetProps = { config: Config; onProof: (proof: CaptchaProof | undefined) => void }

export function CaptchaWidget(props: WidgetProps) {
  const [attempt, setAttempt] = useState(0)
  return <Challenge key={attempt} {...props} retry={() => setAttempt(value => value + 1)} />
}

function Challenge({ config, onProof, retry }: WidgetProps & { retry: () => void }) {
  const { i18n, t } = useTranslation()
  const zh = i18n.language.startsWith('zh')
  const uid = useId().replaceAll(':', '')
  const containerId = `captcha-${uid}`
  const buttonId = `captcha-button-${uid}`
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [verified, setVerified] = useState(false)
  const [open, setOpen] = useState<(() => void) | null>(null)
  useEffect(() => {
    let disposed = false
    let widgetId: string | undefined
    const w = window as CaptchaWindow
    const success = (token: string, randstr?: string) => { if (!disposed) { setFailed(false); setVerified(true); onProof({ token, randstr }) } }
    const fail = () => { if (!disposed) { setVerified(false); onProof(undefined); setFailed(true) } }
    async function init() {
      try {
        if (config.provider === 'cloudflare') {
          await loadScript('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit')
          if (disposed) return
          const container = document.getElementById(containerId)
          if (!container || !w.turnstile) throw new Error('unavailable')
          widgetId = w.turnstile.render(container, { sitekey: config.siteKey, callback: (token: string) => success(token), 'expired-callback': fail, 'error-callback': fail })
        } else if (config.provider === 'tencent') {
          await loadScript('https://turing.captcha.qcloud.com/TJCaptcha.js')
          if (disposed) return
          if (!w.TencentCaptcha || !config.siteKey) throw new Error('unavailable')
          const instance = new w.TencentCaptcha(config.siteKey, (result) => { if (result.ret === 0 && result.ticket && result.randstr && !result.ticket.startsWith('trerror_')) success(result.ticket, result.randstr); else fail() })
          setOpen(() => () => instance.show())
        } else if (config.provider === 'aliyun') {
          w.AliyunCaptchaConfig = { region: config.region ?? 'cn', prefix: config.siteKey ?? '' }
          await loadScript('https://o.alicdn.com/captcha-frontend/aliyunCaptcha/AliyunCaptcha.js')
          if (disposed) return
          if (!w.initAliyunCaptcha) throw new Error('unavailable')
          w.initAliyunCaptcha({ SceneId: config.sceneId, mode: 'popup', element: `#${containerId}`, button: `#${buttonId}`, success: (token: string) => success(token), fail, getInstance: () => {} })
        } else throw new Error('unavailable')
        if (!disposed) setReady(true)
      } catch { fail() }
    }
    void init()
    return () => { disposed = true; if (widgetId && w.turnstile) w.turnstile.remove(widgetId) }
  }, [config, containerId, buttonId, onProof])
  return <div>
    <div id={containerId} />
    {config.provider !== 'cloudflare' && !failed && <Button id={buttonId} type="button" disabled={!ready || verified} onClick={open ?? undefined}>
      {verified ? (zh ? '已完成验证' : 'Verified') : (zh ? '进行人机验证' : 'Verify you are human')}
    </Button>}
    {failed && <div className="form-error auth__retry" role="alert">
      <span>{zh ? '验证加载失败或已失效，请重试。' : 'Verification failed or expired. Please try again.'}</span>
      <Button size="sm" onClick={() => { onProof(undefined); retry() }}>{t('common.retry')}</Button>
    </div>}
  </div>
}
