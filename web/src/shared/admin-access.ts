import type { Permission, UserSelf } from './api/types'

const adminPermissions: Permission[] = [
  'users.read', 'class.members.manage', 'class.profile.write', 'class.timeline.manage',
  'roles.manage', 'invites.manage', 'site.settings.read', 'audit.read', 'system.read', 'feedback.manage',
]

export function canAccessAdmin(user: UserSelf | null) {
  return !!user && adminPermissions.some(permission => user.permissions.includes(permission))
}
