import { registerPluginPresentation } from '../plugin-presentations'

registerPluginPresentation({
  id: 'chess', name: { zh: '国际象棋', en: 'Chess' },
  description: { zh: '班级成员之间的实时棋局', en: 'Live chess games between class members' },
}, import.meta.hot)
