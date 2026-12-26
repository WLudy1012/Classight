import { pluginComponent } from '@/shared/plugin-client'
import { registerClassCenterPlugin } from '../registry'

registerClassCenterPlugin({
  id: 'timetable', order: 20, label: 'timetable.title', description: 'timetable.description', icon: 'calendar', path: 'timetable',
  Overview: pluginComponent('timetable', 'Overview'),
  routes: [{ path: 'timetable', element: pluginComponent('timetable', 'Page') }],
}, import.meta.hot)
