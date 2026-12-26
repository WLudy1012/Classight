import { beforeEach, describe, expect, it } from 'vitest'
import { adminApi, api, authApi, meApi } from '..'
import { mockTransport } from './transport'
import { getDb, persist, resetDb } from './db'
import { spaceApi, spacePath } from '@/features/personal-space/api'

beforeEach(() => {
  localStorage.clear()
  resetDb()
  api.setTransport(mockTransport(0))
  api.setAccessToken(null)
  api.setRefresher(async () => null, () => {})
})

async function admin() {
  const r = await authApi.login({ account: 'admin', password: 'Admin123!' })
  api.setAccessToken(r.accessToken)
  return r
}

describe('temporary secondary passwords', () => {
  it('keeps the main password, is single use and expires after two hours', async () => {
    await admin()
    const account = await adminApi.createUser({ username: 'tp_user', displayName: 'TP User', password: 'MainPass12345!', roles: ['同学'] })
    const before = Date.now()
    const reset = await adminApi.resetPassword(account.id, account.version)
    expect(reset.temporaryPassword).toBeTruthy()
    const expires = new Date(reset.temporaryPasswordExpiresAt!).getTime()
    expect(expires).toBeGreaterThan(before + 2 * 3600 * 1000 - 5000)
    expect(expires).toBeLessThan(before + 2 * 3600 * 1000 + 5000)

    api.setAccessToken(null)
    await authApi.login({ account: 'tp_user', password: 'MainPass12345!' })
    const temporaryLogin = await authApi.login({ account: 'tp_user', password: reset.temporaryPassword })
    expect(temporaryLogin.user.username).toBe('tp_user')
    await expect(authApi.login({ account: 'tp_user', password: reset.temporaryPassword })).rejects.toMatchObject({ status: 401 })
    await authApi.login({ account: 'tp_user', password: 'MainPass12345!' })

    // Expired temporary passwords are rejected while the main password still works.
    await admin()
    const user = await adminApi.user(account.id)
    const second = await adminApi.resetPassword(account.id, user.version)
    const stored = getDb().users.find((x) => x.id === account.id)!
    stored.temporaryPasswordExpiresAt = new Date(Date.now() - 1000).toISOString()
    persist()
    api.setAccessToken(null)
    await expect(authApi.login({ account: 'tp_user', password: second.temporaryPassword })).rejects.toMatchObject({ status: 401 })
    await authApi.login({ account: 'tp_user', password: 'MainPass12345!' })
  })

  it('lets a new account set its main password after signing in with the temporary one', async () => {
    await admin()
    const created = await adminApi.createUser({ username: 'fresh_user', displayName: 'Fresh', roles: ['同学'] })
    expect(created.temporaryPassword).toBeTruthy()
    expect(created.passwordChangeRequired).toBe(true)
    api.setAccessToken(null)
    const login = await authApi.login({ account: 'fresh_user', password: created.temporaryPassword! })
    expect(login.user.passwordChangeRequired).toBe(true)
    api.setAccessToken(login.accessToken)
    await authApi.changePassword({ newPassword: 'FreshMain12345!' })
    const me = await authApi.me()
    expect(me.passwordChangeRequired).toBe(false)
    api.setAccessToken(null)
    await authApi.login({ account: 'fresh_user', password: 'FreshMain12345!' })
  })
})

describe('account protection and real names', () => {
  it('prevents deleting, disabling or demoting SuperAdmin accounts', async () => {
    await admin()
    const owner = await adminApi.createUser({ username: 'second_owner', displayName: 'Second Owner', password: 'OwnerPass12345!', roles: ['SuperAdmin'] })
    await expect(adminApi.deleteUser(owner.id, owner.version)).rejects.toMatchObject({ status: 409 })
    await expect(adminApi.disableUser(owner.id, owner.version)).rejects.toMatchObject({ status: 409 })
    const roles = await adminApi.roles()
    const memberRole = roles.find((role) => role.name === '同学')!
    await expect(adminApi.setUserRoles(owner.id, [memberRole.id], owner.version)).rejects.toMatchObject({ status: 409 })
    const still = await adminApi.user(owner.id)
    expect(still.status).toBe('active')
    expect(still.roles).toContain('SuperAdmin')
    // A temporary password can still be generated for a SuperAdmin without affecting the main password.
    const reset = await adminApi.resetPassword(owner.id, owner.version)
    expect(reset.temporaryPassword).toBeTruthy()
    api.setAccessToken(null)
    await authApi.login({ account: 'second_owner', password: 'OwnerPass12345!' })
  })

  it('stores, searches and edits real names on accounts', async () => {
    await admin()
    const created = await adminApi.createUser({ username: 'realname_user', displayName: '昵称', realName: '张伟', password: 'MemberPass12345!', roles: ['同学'] })
    expect(created.realName).toBe('张伟')
    const found = await adminApi.users({ q: '张伟' })
    expect(found.items.map((u) => u.id)).toContain(created.id)
    const updated = await adminApi.updateUser(created.id, { realName: '张伟明', version: created.version })
    expect(updated.realName).toBe('张伟明')
    api.setAccessToken(null)
    const login = await authApi.login({ account: 'realname_user', password: 'MemberPass12345!' })
    api.setAccessToken(login.accessToken)
    expect(login.user.realName).toBe('张伟明')
    const mine = await meApi.updateProfile({ realName: '张伟', version: login.user.version })
    expect(mine.realName).toBe('张伟')
  })
})

describe('personal space addresses', () => {
  it('uses the account name for /spaces links', async () => {
    const login = await authApi.login({ account: 'student', password: 'Student123!' })
    api.setAccessToken(login.accessToken)
    await spaceApi.save({ mode: 'template', template: 'poster', title: '我的主页', intro: '欢迎', html: null, destination: null, isPublic: true, version: 0 })
    const byName = await spaceApi.read(login.user.username)
    expect(byName.username).toBe(login.user.username)
    expect(spacePath(login.user.username)).toBe('/spaces/student')
    expect(byName.title).toBe('我的主页')
    const directory = await spaceApi.directory()
    expect(directory.find((space) => space.userId === login.user.id)?.username).toBe('student')
  })
})
