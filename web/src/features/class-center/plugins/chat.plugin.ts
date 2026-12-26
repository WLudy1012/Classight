import { pluginComponent } from '@/shared/plugin-client'
import { registerClassCenterPlugin } from '../registry'

registerClassCenterPlugin({
  id: 'chat', order: 40, label: 'chat.title', description: 'chat.description', icon: 'chat', path: 'chat', permission: 'chat.read',
  routes: [{ path: 'chat', element: pluginComponent('chat', 'Page') }],
}, import.meta.hot)
