import { pluginComponent } from '@/shared/plugin-client'
import { registerClassCenterPlugin } from '../registry'

registerClassCenterPlugin({
  id: 'member-identity',
  order: 20,
  label: 'memberIdentity.title',
  description: 'memberIdentity.description',
  icon: 'shield',
  path: 'identity',
  category: 'account',
  routes: [{ path: 'identity', element: pluginComponent('member-identity', 'Page') }],
}, import.meta.hot)
