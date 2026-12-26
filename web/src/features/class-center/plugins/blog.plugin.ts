import { pluginComponent } from '@/shared/plugin-client'
import { registerClassCenterPlugin } from '../registry'

registerClassCenterPlugin({
  id: 'blog', order: 30, label: 'blog.title', description: 'blog.description', icon: 'file', path: 'blog', permission: 'blog.read',
  routes: [{ path: 'blog/*', element: pluginComponent('blog', 'Page') }],
}, import.meta.hot)
