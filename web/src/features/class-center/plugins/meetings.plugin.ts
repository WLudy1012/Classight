import { pluginComponent } from '@/shared/plugin-client'
import { registerClassCenterPlugin } from '../registry'

registerClassCenterPlugin({
  id: 'meetings',
  order: 10,
  label: 'queue.title',
  description: 'center.meetingsDescription',
  icon: 'mic',
  path: 'meetings',
  routes: [
    { path: 'meetings', legacyPath: '/queue', element: pluginComponent('meetings', 'QueueListPage') },
    { path: 'meetings/:sessionId', legacyPath: '/queue/:sessionId', element: pluginComponent('meetings', 'QueueSessionPage') },
  ],
  DockEntry: pluginComponent('meetings', 'MeetingDockEntry'),
}, import.meta.hot)
