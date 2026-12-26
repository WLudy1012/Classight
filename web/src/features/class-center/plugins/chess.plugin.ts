import { pluginComponent } from '@/shared/plugin-client'
import { registerClassCenterPlugin } from '../registry'

registerClassCenterPlugin({
  id: 'chess', order: 50, label: 'chess.title', description: 'chess.description',
  icon: 'chess', path: 'chess', permission: 'chess.play',
  routes: [{ path: 'chess/*', element: pluginComponent('chess', 'Page') }],
}, import.meta.hot)
