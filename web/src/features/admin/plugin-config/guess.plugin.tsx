import { pluginComponent } from '@/shared/plugin-client'
import { registerPluginPresentation } from '../plugin-presentations'

registerPluginPresentation({
  id: 'guess', name: { zh: '猜谜实验室', en: 'Guess Lab' },
  description: { zh: '猜方块与猜化学式，配置 AI 联网判题', en: 'Guess blocks or chemical formulas with web-backed AI answers' },
  Settings: pluginComponent<{ readOnly: boolean }>('guess', 'ModelSettings'),
}, import.meta.hot)
