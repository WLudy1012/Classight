import { pluginComponent } from '@/shared/plugin-client'
import { registerClassCenterPlugin } from '../registry'

registerClassCenterPlugin({
  id: 'guess', order: 55, label: 'guess.title', description: 'guess.description',
  icon: 'guess', path: 'guess', permission: 'guess.play',
  routes: [{ path: 'guess/*', element: pluginComponent('guess', 'Page') }],
}, import.meta.hot)
