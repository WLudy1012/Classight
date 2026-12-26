import { registerPluginPresentation } from '../plugin-presentations'

registerPluginPresentation({
  id: 'announcements', name: { zh: '公告栏', en: 'Noticeboard' },
  description: { zh: '发布、置顶和撤下班级通知', en: 'Publish, pin and withdraw class announcements' },
}, import.meta.hot)
