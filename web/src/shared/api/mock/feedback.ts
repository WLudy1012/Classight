import { feedbackCategories, feedbackFields, feedbackStatuses, type FeedbackDetail, type FeedbackSummary } from '@/features/feedback/api'
import { ApiError } from '../errors'
import { getDb, newId, persist } from './db'
import type { Ctx } from './handlers'
import type { Kit } from './speech'

const memberPath = '/me/feedback'
const adminPath = '/admin/feedback'
const items = () => getDb().feedback ??= []
const missing = () => ApiError.from(404, 'resource.not_found', 'Feedback not found')
const invalid = (field: string) => ApiError.from(400, 'validation.failed', 'Validation failed', { [field]: ['invalid'] })

function text(value: unknown, field: keyof typeof feedbackFields, required = true) {
  if (value == null && !required) return ''
  if (typeof value !== 'string' || value.length > feedbackFields[field] || (required && !value.trim())) throw invalid(field)
  return value.trim()
}

function list(ctx: Ctx, authorId?: string): FeedbackSummary[] {
  const { category, status } = ctx.query
  if (category && !feedbackCategories.some((value) => value === category)) throw invalid('category')
  if (status && !feedbackStatuses.some((value) => value === status)) throw invalid('status')
  return items().filter((item) => (!authorId || item.authorId === authorId) && (!category || item.category === category) && (!status || item.status === status))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id))
    .map(({ body: _body, replies: _replies, ...summary }) => summary)
}

function find(id: string | undefined, authorId?: string) {
  const item = items().find((current) => current.id === id && (!authorId || current.authorId === authorId))
  if (!item) throw missing()
  return item
}

export function registerFeedbackRoutes({ route, status, currentUser, need, paginate }: Kit) {
  route('GET', memberPath, (ctx) => paginate(list(ctx, currentUser(ctx).id), ctx.query))
  route('GET', `${memberPath}/:id`, (ctx) => find(ctx.params.id, currentUser(ctx).id))
  route('POST', memberPath, (ctx) => {
    const user = currentUser(ctx)
    const category = feedbackCategories.find((value) => value === ctx.body?.category)
    if (!category) throw invalid('category')
    const now = new Date().toISOString()
    const item: FeedbackDetail = {
      id: newId(), authorId: user.id, authorName: user.displayName, category,
      title: text(ctx.body?.title, 'title'), body: text(ctx.body?.body, 'body'),
      status: 'new', version: 1, replies: [], createdAt: now, updatedAt: now,
    }
    items().push(item)
    persist()
    return status(201, item)
  })
  route('GET', adminPath, (ctx) => { need(ctx, 'feedback.manage'); return paginate(list(ctx), ctx.query) })
  route('GET', `${adminPath}/:id`, (ctx) => { need(ctx, 'feedback.manage'); return find(ctx.params.id) })
  route('PATCH', `${adminPath}/:id`, (ctx) => {
    const user = need(ctx, 'feedback.manage')
    const item = find(ctx.params.id)
    const nextStatus = feedbackStatuses.find((value) => value === ctx.body?.status)
    if (!nextStatus) throw invalid('status')
    if (!Number.isSafeInteger(ctx.body?.version)) throw invalid('version')
    if (item.version !== ctx.body.version) throw ApiError.from(409, 'resource.version_mismatch', 'Feedback has changed')
    const reply = text(ctx.body?.reply, 'reply', false)
    if (item.status === nextStatus && !reply) return item
    const now = new Date().toISOString()
    const updated = { ...item, status: nextStatus, version: item.version + 1, updatedAt: now }
    if (reply) updated.replies = [...item.replies, { id: newId(), authorName: user.displayName, body: reply, createdAt: now }]
    items()[items().indexOf(item)] = updated
    persist()
    return updated
  })
}
