import { lazy } from 'react'
import { registerAdminModule } from '../registry'

registerAdminModule({ id: 'dashboard', group: 'overview', order: 0, label: 'admin.nav.dashboard', icon: 'home', path: '', element: lazy(() => import('./dashboard')) })

registerAdminModule({
  id: 'class-profile',
  group: 'class',
  order: 10,
  label: 'admin.nav.classProfile',
  icon: 'info',
  path: 'class',
  permission: 'class.profile.write',
  element: lazy(() => import('./classProfile')),
})

registerAdminModule({
  id: 'people', group: 'people', order: 20, label: 'admin.nav.peopleDirectory', icon: 'users',
  path: 'people', permission: ['users.read', 'class.members.manage'], element: lazy(() => import('./people')),
})

registerAdminModule({
  id: 'timeline',
  group: 'class',
  order: 12,
  label: 'admin.nav.timeline',
  icon: 'timeline',
  path: 'timeline',
  permission: 'class.timeline.manage',
  element: lazy(() => import('./timeline')),
})

registerAdminModule({
  id: 'roles',
  group: 'people',
  order: 21,
  label: 'admin.nav.roles',
  icon: 'shield',
  path: 'roles',
  permission: 'roles.manage',
  element: lazy(() => import('./roles')),
})

registerAdminModule({
  id: 'invites',
  group: 'people',
  order: 22,
  label: 'admin.nav.invites',
  icon: 'ticket',
  path: 'invites',
  permission: 'invites.manage',
  element: lazy(() => import('./invites')),
})

registerAdminModule({
  id: 'registrations',
  group: 'people',
  order: 23,
  label: 'admin.nav.registrations',
  icon: 'user',
  path: 'registrations',
  permission: 'users.read',
  element: lazy(() => import('./registrations')),
})

registerAdminModule({ id: 'settings', group: 'site', order: 30, label: 'admin.nav.settings', icon: 'sliders', path: 'settings', permission: 'site.settings.read', element: lazy(() => import('./settings')) })

registerAdminModule({
  id: 'audit',
  group: 'site',
  order: 31,
  label: 'admin.nav.audit',
  icon: 'activity',
  path: 'audit',
  permission: 'audit.read',
  element: lazy(() => import('./audit')),
})

registerAdminModule({
  id: 'system',
  group: 'site',
  order: 32,
  label: 'admin.nav.system',
  icon: 'server',
  path: 'system',
  permission: 'system.read',
  element: lazy(() => import('./system')),
})

registerAdminModule({ id: 'plugins', group: 'site', order: 31, label: 'admin.nav.plugins', icon: 'grid', path: 'plugins', permission: 'site.settings.read', element: lazy(() => import('./plugins')) })

registerAdminModule({ id: 'sponsors', group: 'site', order: 33, label: 'about.sponsors', icon: 'star', path: 'sponsors', permission: 'site.settings.read', element: lazy(() => import('./sponsors')) })

registerAdminModule({ id: 'feedback', group: 'site', order: 35, label: 'feedback.admin', icon: 'chat', path: 'feedback', permission: 'feedback.manage', element: lazy(() => import('./feedback')) })
