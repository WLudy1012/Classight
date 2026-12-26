import { pluginComponent } from '@/shared/plugin-client'
import { registerClassCenterPlugin } from '../registry'

registerClassCenterPlugin({
  id: 'announcements', order: 5, label: 'announcements.title', description: 'announcements.description',
  icon: 'announcement', path: 'announcements', permission: 'announcements.read',
  Overview: pluginComponent('announcements', 'Overview'),
  routes: [{ path: 'announcements/*', element: pluginComponent('announcements', 'Page') }],
}, import.meta.hot)
