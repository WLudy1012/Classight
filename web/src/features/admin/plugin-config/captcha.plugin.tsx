import { registerPluginPresentation } from '../plugin-presentations'
import { pluginComponent } from '@/shared/plugin-client'

registerPluginPresentation({ id: 'captcha', name: { zh: '人机验证', en: 'Human verification' }, description: { zh: '保护登录和注册', en: 'Protect sign-in and registration' }, Settings: pluginComponent<{ readOnly: boolean }>('captcha', 'CaptchaSettings') }, import.meta.hot)
