import type { Announcement, NoticeInput } from '@/features/announcements/api'
import { ApiError } from '../errors'
import { getDb, newId, persist } from './db'
import type { Ctx } from './handlers'
import { isPluginEnabled } from './plugin-state'
import type { Kit } from './speech'

const path = '/plugins/announcements/api/notices'
const items = () => getDb().announcements ??= []
const missing = () => ApiError.from(404, 'resource.not_found', 'Announcement not found')
const invalid = (field: string) => ApiError.from(400, 'validation.failed', 'Validation failed', { [field]: ['invalid'] })
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

function content(ctx: Ctx): NoticeInput {
  const text = (field: string, max: number) => {
    const value = ctx.body?.[field]
    if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw invalid(field)
    return value.trim()
  }
  const pinned = ctx.body?.pinned ?? false
  if (typeof pinned !== 'boolean') throw invalid('pinned')
  return { title: text('title', 160), body: text('body', 12000), pinned }
}

function find(ctx: Ctx) {
  const item = items().find((entry) => entry.id === ctx.params.id)
  if (!item) throw missing()
  return item
}

function forUpdate(ctx: Ctx) {
  const item = find(ctx)
  const header = ctx.headers['If-Match'] ?? ctx.headers['if-match']
  const version = header === undefined ? ctx.body?.version : Number(header.replace(/^"|"$/g, ''))
  if (!Number.isSafeInteger(version)) throw invalid('version')
  if (item.version !== version) throw ApiError.from(409, 'resource.version_mismatch', 'Announcement has changed')
  return item
}

export function registerAnnouncementRoutes({ route, status, need, paginate, rolePermissions }: Kit) {
  function authorize(ctx: Ctx, manage = false) {
    const user = manage ? need(ctx, 'announcements.read', 'announcements.manage') : need(ctx, 'announcements.read')
    if (!isPluginEnabled('announcements')) throw missing()
    return user
  }
  route('GET', path, (ctx) => {
    const scope = ctx.query.scope || 'published'
    authorize(ctx, scope === 'withdrawn')
    if (scope !== 'published' && scope !== 'withdrawn') throw invalid('scope')
    const term = String(ctx.query.q ?? '').trim().toLowerCase()
    if (term.length > 100) throw invalid('q')
    const list = items().filter(item => item.status === scope &&
      (!term || [item.title, item.body, item.authorName].some(value => value.toLowerCase().includes(term))))
    list.sort((a, b) => (scope === 'withdrawn' ? b.updatedAt.localeCompare(a.updatedAt) :
      Number(b.pinned) - Number(a.pinned) || b.publishedAt.localeCompare(a.publishedAt)) || b.id.localeCompare(a.id))
    return paginate(list, ctx.query)
  })
  route('GET', `${path}/:id`, (ctx) => {
    const user = authorize(ctx)
    const item = find(ctx)
    if (item.status === 'withdrawn' && !rolePermissions(user.roles).includes('announcements.manage')) throw missing()
    return item
  })
  route('POST', path, (ctx) => {
    const user = authorize(ctx, true)
    const fields = content(ctx)
    const id = ctx.body?.clientId ?? newId()
    if (typeof id !== 'string' || !uuid.test(id) || id === '00000000-0000-0000-0000-000000000000') throw invalid('clientId')
    const old = items().find((item) => item.id === id)
    if (old) {
      if (old.authorId !== user.id || old.title !== fields.title || old.body !== fields.body || old.pinned !== fields.pinned || old.status !== 'published')
        throw ApiError.from(409, 'resource.conflict', 'Announcement already exists')
      return status(201, old)
    }
    const now = new Date().toISOString()
    const item: Announcement = { ...fields, id, status: 'published', authorId: user.id, authorName: user.displayName, publishedAt: now, updatedAt: now, version: 1 }
    items().push(item)
    persist()
    return status(201, item)
  })
  route('PUT', `${path}/:id`, (ctx) => {
    authorize(ctx, true)
    const item = forUpdate(ctx)
    const fields = content(ctx)
    Object.assign(item, fields, { pinned: item.status === 'published' && fields.pinned, version: item.version + 1, updatedAt: new Date().toISOString() })
    persist()
    return item
  })
  route('PATCH', `${path}/:id/status`, (ctx) => {
    authorize(ctx, true)
    const item = forUpdate(ctx)
    const state = ctx.body?.status
    if (state !== 'published' && state !== 'withdrawn') throw invalid('status')
    if (state !== item.status) {
      const now = new Date().toISOString()
      Object.assign(item, { status: state, pinned: false, version: item.version + 1, updatedAt: now })
      if (state === 'published') item.publishedAt = now
      persist()
    }
    return item
  })
}
