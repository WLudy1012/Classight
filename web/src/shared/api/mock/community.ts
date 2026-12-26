import type { Article, BlogAttachment, BlogComment } from '@/features/blog/api'
import { getDb, newId, persist } from './db'
import { dropFile, getFile, putFile } from './files'
import { isPluginEnabled } from './plugin-state'
import type { Ctx } from './handlers'
import type { Kit } from './speech'
import { ApiError } from '../errors'

const blog = '/plugins/blog/api/posts'
const chat = '/plugins/chat/api/messages'
const chatApi = '/plugins/chat/api'
const missing = () => ApiError.from(404, 'resource.not_found', 'Not found')
const forbidden = () => ApiError.from(403, 'permission.denied', 'Permission denied')
const invalid = (field: string) => ApiError.from(400, 'validation.failed', 'Validation failed', { [field]: ['invalid'] })
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const mediaTypes = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'video/mp4', 'video/webm', 'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/flac', 'audio/x-flac'])

function enabled(id: string) {
  if (!isPluginEnabled(id)) throw missing()
}

function text(value: unknown, field: string, max: number, required = false): string {
  if (value == null && !required) return ''
  if (typeof value !== 'string' || value.length > max || required && !value.trim()) throw invalid(field)
  return value.trim()
}

function version(ctx: Ctx, supplied: unknown, expected: number) {
  const match = ctx.headers['If-Match'] ?? ctx.headers['if-match']
  const value = match === undefined ? supplied : Number(match.replace(/^"|"$/g, ''))
  if (typeof value !== 'number' || !Number.isInteger(value)) throw invalid('version')
  if (value !== expected) throw ApiError.from(409, 'resource.version_mismatch', 'Version conflict')
}

export function registerCommunityRoutes({ route, status, need, paginate, rolePermissions }: Kit) {
  const articles = () => getDb().blog ??= []
  const messages = () => getDb().chat ??= []

  function findArticle(id: string | undefined, user: string) {
    const item = articles().find((post) => post.info.id === id)
    if (!item || !item.info.publishedAt && item.info.authorId !== user) throw missing()
    return item
  }

  function publishedComments(ctx: Ctx) {
    enabled('blog')
    const post = articles().find((item) => item.info.id === ctx.params.id && item.info.publishedAt)
    if (!post) throw missing()
    const byPost = getDb().blogComments ??= {}
    return byPost[post.info.id] ??= []
  }

  function save(ctx: Ctx, existing: boolean) {
    const user = need(ctx, 'blog.read', 'blog.write')
    enabled('blog')
    const old = existing ? findArticle(ctx.params.id, user.id) : undefined
    if (old && old.info.authorId !== user.id) throw forbidden()
    if (old) version(ctx, ctx.body?.version, old.info.version)
    const published = ctx.body?.published === true
    const format = ctx.body?.format ?? old?.format ?? 'text'
    if (format !== 'text' && format !== 'markdown' && format !== 'html') throw invalid('format')
    const attachments = old?.attachments ?? []
    const now = new Date().toISOString()
    const article: Article = {
      info: {
        id: old?.info.id ?? newId(), authorId: user.id, authorName: old?.info.authorName ?? user.displayName,
        title: text(ctx.body?.title, 'title', 160, true), summary: text(ctx.body?.summary, 'summary', 280),
        version: (old?.info.version ?? 0) + 1, updatedAt: now, publishedAt: published ? old?.info.publishedAt ?? now : null,
      },
      body: text(ctx.body?.body, 'body', 16000, published && attachments.length === 0),
      format, attachments,
    }
    if (old) articles()[articles().indexOf(old)] = article
    else articles().push(article)
    persist()
    return existing ? article : status(201, article)
  }

  route('GET', blog, (ctx) => {
    const user = need(ctx, 'blog.read')
    enabled('blog')
    const scope = ctx.query.scope ?? 'published'
    if (scope !== 'published' && scope !== 'mine' && scope !== '') throw invalid('scope')
    const search = text(ctx.query.q, 'q', 100).toLocaleLowerCase()
    const selected = articles().map(({ info }) => info)
      .filter((item) => (scope === 'mine' ? item.authorId === user.id : item.publishedAt) && [item.title, item.summary].some((value) => value.toLocaleLowerCase().includes(search)))
      .sort((a, b) => (scope === 'mine' ? b.updatedAt.localeCompare(a.updatedAt) : b.publishedAt!.localeCompare(a.publishedAt!)) || b.id.localeCompare(a.id))
    return paginate(selected, ctx.query)
  })
  route('GET', `${blog}/:id`, (ctx) => { const user = need(ctx, 'blog.read'); enabled('blog'); return findArticle(ctx.params.id, user.id) })
  route('GET', `${blog}/:id/comments`, (ctx) => {
    need(ctx, 'blog.read')
    return paginate([...publishedComments(ctx)].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)), ctx.query)
  })
  route('POST', `${blog}/:id/comments`, (ctx) => {
    const user = need(ctx, 'blog.read', 'blog.comment')
    const comments = publishedComments(ctx)
    const body = text(typeof ctx.body?.body === 'string' ? ctx.body.body.trim() : ctx.body?.body, 'body', 1000, true)
    const comment: BlogComment = { id: newId(), authorId: user.id, authorName: user.displayName, body, createdAt: new Date().toISOString() }
    comments.push(comment)
    persist()
    return status(201, comment)
  })
  route('DELETE', `${blog}/:id/comments/:commentId`, (ctx) => {
    const user = need(ctx, 'blog.read')
    const comments = publishedComments(ctx)
    const index = comments.findIndex((item) => item.id === ctx.params.commentId)
    const comment = comments[index]
    if (!comment) throw missing()
    if (comment.authorId !== user.id && !rolePermissions(user.roles).includes('blog.moderate')) throw forbidden()
    comments.splice(index, 1)
    persist()
    return status(204)
  })
  route('POST', blog, (ctx) => save(ctx, false))
  route('PUT', `${blog}/:id`, (ctx) => save(ctx, true))
  route('POST', `${blog}/:id/attachments`, (ctx) => {
    const user = need(ctx, 'blog.read', 'blog.write')
    enabled('blog')
    const item = findArticle(ctx.params.id, user.id)
    if (item.info.authorId !== user.id) throw missing()
    const file = ctx.body instanceof FormData ? ctx.body.get('file') : null
    if (!(file instanceof File) || !file.size) throw invalid('file')
    if (file.size > getDb().settings.storage.maxUploadMb * 1024 * 1024) throw ApiError.from(413, 'blog.file_too_large')
    if (!mediaTypes.has(file.type)) throw ApiError.from(422, 'blog.file_type')
    item.attachments ??= []
    if (item.attachments.length >= 12) throw ApiError.from(409, 'blog.attachment_limit')
    const attachment: BlogAttachment = { id: newId(), name: file.name, contentType: file.type, size: file.size }
    putFile(attachment.id, file)
    item.attachments.push(attachment)
    persist()
    return status(201, attachment)
  })
  route('GET', `${blog}/:id/attachments/:attachmentId`, (ctx) => {
    const user = need(ctx, 'blog.read')
    enabled('blog')
    const item = findArticle(ctx.params.id, user.id)
    const attachment = item.attachments?.find((file) => file.id === ctx.params.attachmentId)
    if (!attachment) throw missing()
    const bytes = getFile(attachment.id)
    if (!bytes) throw ApiError.from(404, 'blog.file_missing')
    return bytes
  })
  route('DELETE', `${blog}/:id/attachments/:attachmentId`, (ctx) => {
    const user = need(ctx, 'blog.read', 'blog.write')
    enabled('blog')
    const item = findArticle(ctx.params.id, user.id)
    if (item.info.authorId !== user.id) throw forbidden()
    const attachment = item.attachments?.find((file) => file.id === ctx.params.attachmentId)
    if (!attachment || !item.attachments) throw missing()
    if (item.info.publishedAt && !item.body && item.attachments.length === 1) throw ApiError.from(409, 'blog.attachment_required')
    item.attachments = item.attachments.filter((file) => file.id !== attachment.id)
    dropFile(attachment.id)
    persist()
    return status(204)
  })
  route('DELETE', `${blog}/:id`, (ctx) => {
    const user = need(ctx, 'blog.read')
    enabled('blog')
    const item = findArticle(ctx.params.id, user.id)
    const perms = rolePermissions(user.roles)
    if (!(item.info.authorId === user.id && perms.includes('blog.write')) && !(item.info.publishedAt && perms.includes('blog.moderate'))) throw forbidden()
    version(ctx, ctx.query.version === undefined ? undefined : Number(ctx.query.version), item.info.version)
    for (const attachment of item.attachments ?? []) dropFile(attachment.id)
    delete getDb().blogComments?.[item.info.id]
    articles().splice(articles().indexOf(item), 1)
    persist()
    return status(204)
  })

  const classId = 'c1a55c00-0000-4000-8000-00000000c1a5'
  const conversationList = () => getDb().chatConversations ??= []
  const readState = () => getDb().chatReads ??= {}
  function classRoom() {
    const list = conversationList()
    let room = list.find((item) => item.kind === 'class')
    if (!room) {
      room = { id: classId, kind: 'class', title: '班级群聊', createdBy: '', createdAt: new Date().toISOString(), memberIds: [] }
      list.push(room)
      persist()
    }
    return room
  }
  const conversationMessages = (conversation: { id: string; kind: string }) =>
    messages().filter((message) => (message.conversationId ?? null) === (conversation.kind === 'class' ? null : conversation.id))
  const displayName = (id: string) => getDb().users.find((user) => user.id === id)?.displayName ?? ''
  const unreadKey = (conversationId: string, userId: string) => `${conversationId}:${userId}`
  const lastMessageId = (conversation: { id: string; kind: string }) => conversationMessages(conversation).at(-1)?.id ?? 0
  function accessible(ctx: Ctx) {
    const user = need(ctx, 'chat.read')
    enabled('chat')
    const list = [classRoom(), ...conversationList().filter((item) => item.kind !== 'class' && item.memberIds.includes(user.id))]
    return { user, list }
  }
  function open(ctx: Ctx) {
    const { user, list } = accessible(ctx)
    const conversation = list.find((item) => item.id === ctx.params.id)
    if (!conversation) throw missing()
    return { user, conversation }
  }
  function markRead(conversationId: string, userId: string, upto: number) {
    const key = unreadKey(conversationId, userId)
    if (upto > (readState()[key] ?? 0)) { readState()[key] = upto; persist() }
  }
  function conversationView(conversation: { id: string; kind: string; title: string; createdBy: string; memberIds: string[]; leftIds?: string[] }, user: { id: string }) {
    const list = conversationMessages(conversation)
    const last = list.at(-1)
    const key = unreadKey(conversation.id, user.id)
    if (readState()[key] === undefined) { readState()[key] = conversation.kind === 'class' ? last?.id ?? 0 : 0; persist() }
    const read = readState()[key]!
    const memberIds = conversation.kind === 'class' ? [] : conversation.memberIds
    const memberNames = memberIds.map(displayName)
    const known = conversation.kind === 'class' ? [] : [...conversation.memberIds, ...(conversation.leftIds ?? [])]
    const title = conversation.kind === 'class' ? conversation.title
      : conversation.kind === 'direct' ? displayName(known.find((id) => id !== user.id) ?? '')
        : conversation.title
    return {
      id: conversation.id, kind: conversation.kind, title, createdBy: conversation.createdBy, memberIds, memberNames,
      lastId: last?.id ?? 0, lastBody: last ? last.deleted ? '' : last.body : null, lastSender: last?.senderName ?? null,
      lastAt: last?.sentAt ?? null, unread: list.filter((message) => message.id > read && !message.deleted).length,
    }
  }
  function sendMessage(ctx: Ctx, conversation: { id: string; kind: string }) {
    const user = need(ctx, 'chat.read', 'chat.send')
    enabled('chat')
    const clientId = ctx.body?.clientId
    if (typeof clientId !== 'string' || !uuid.test(clientId) || clientId === '00000000-0000-0000-0000-000000000000') throw invalid('clientId')
    const body = text(ctx.body?.body, 'body', 2000, true)
    const all = messages()
    let stored = all.find((message) => message.senderId === user.id && message.clientId === clientId)
    if (!stored) {
      if (all.filter((message) => message.senderId === user.id && Date.parse(message.sentAt) > Date.now() - 60_000).length >= 30) throw ApiError.from(429, 'rate.limited', 'Too many messages')
      stored = {
        id: (all.at(-1)?.id ?? 0) + 1, clientId, senderId: user.id, senderName: user.displayName, body,
        sentAt: new Date().toISOString(), deleted: false,
        conversationId: conversation.kind === 'class' ? null : conversation.id,
      }
      all.push(stored)
      markRead(conversation.id, user.id, stored.id)
      persist()
    }
    const { clientId: _, conversationId: __, ...message } = stored
    return message
  }
  function removeMessage(ctx: Ctx, conversation: { id: string; kind: string }) {
    const user = need(ctx, 'chat.read')
    enabled('chat')
    const item = conversationMessages(conversation).find((message) => message.id === Number(ctx.params.messageId ?? ctx.params.id))
    if (!item) throw missing()
    const perms = rolePermissions(user.roles)
    if (!(item.senderId === user.id && perms.includes('chat.send')) && !perms.includes('chat.moderate')) throw forbidden()
    item.body = ''
    item.deleted = true
    persist()
    return status(204)
  }

  route('GET', `${chatApi}/conversations`, (ctx) => {
    const { user, list } = accessible(ctx)
    const items = list.map((conversation) => conversationView(conversation, user))
      .sort((a, b) => (b.lastAt ?? '').localeCompare(a.lastAt ?? ''))
    return { items }
  })
  route('GET', `${chatApi}/conversations/:id`, (ctx) => {
    const { user, conversation } = open(ctx)
    return conversationView(conversation, user)
  })
  route('POST', `${chatApi}/conversations/direct`, (ctx) => {
    const user = need(ctx, 'chat.read', 'chat.send')
    enabled('chat')
    const otherId = ctx.body?.userId
    if (typeof otherId !== 'string' || !uuid.test(otherId) || otherId === user.id) throw invalid('userId')
    if (!getDb().users.some((item) => item.id === otherId && item.status === 'active')) throw missing()
    const list = conversationList()
    let conversation = list.find((item) => item.kind === 'direct' && item.memberIds.includes(user.id) && item.memberIds.includes(otherId))
    if (!conversation) conversation = list.find((item) => item.kind === 'direct' && (item.memberIds.includes(user.id) || item.leftIds?.includes(user.id)) && item.memberIds.includes(otherId))
    if (conversation) {
      if (!conversation.memberIds.includes(user.id)) {
        conversation.memberIds.push(user.id)
        conversation.leftIds = conversation.leftIds?.filter((id) => id !== user.id)
        readState()[unreadKey(conversation.id, user.id)] = lastMessageId(conversation)
        persist()
      }
      return conversationView(conversation, user)
    }
    conversation = { id: newId(), kind: 'direct', title: '', createdBy: user.id, createdAt: new Date().toISOString(), memberIds: [user.id, otherId] }
    list.push(conversation)
    readState()[unreadKey(conversation.id, otherId)] = 0
    persist()
    return status(201, conversationView(conversation, user))
  })
  route('POST', `${chatApi}/conversations/group`, (ctx) => {
    const user = need(ctx, 'chat.read', 'chat.send')
    enabled('chat')
    const title = text(ctx.body?.title, 'title', 100, true)
    const requested = Array.isArray(ctx.body?.memberIds) ? ctx.body.memberIds.filter((id: unknown): id is string => typeof id === 'string') : []
    const memberIds = [...new Set([user.id, ...requested])]
    if (memberIds.length < 2 || memberIds.length > 50) throw invalid('memberIds')
    if (memberIds.some((id) => !getDb().users.some((item) => item.id === id && item.status === 'active'))) throw invalid('memberIds')
    const conversation = { id: newId(), kind: 'group' as const, title, createdBy: user.id, createdAt: new Date().toISOString(), memberIds }
    conversationList().push(conversation)
    for (const id of memberIds) readState()[unreadKey(conversation.id, id)] = 0
    persist()
    return status(201, conversationView(conversation, user))
  })
  route('PATCH', `${chatApi}/conversations/:id`, (ctx) => {
    const { user, conversation } = open(ctx)
    if (conversation.kind !== 'group') throw forbidden()
    if (conversation.createdBy !== user.id && !rolePermissions(user.roles).includes('chat.moderate')) throw forbidden()
    conversation.title = text(ctx.body?.title, 'title', 100, true)
    persist()
    return conversationView(conversation, user)
  })
  route('POST', `${chatApi}/conversations/:id/members`, (ctx) => {
    const { user, conversation } = open(ctx)
    if (conversation.kind !== 'group') throw forbidden()
    if (conversation.createdBy !== user.id && !rolePermissions(user.roles).includes('chat.moderate')) throw forbidden()
    const requested: string[] = Array.isArray(ctx.body?.userIds) ? ctx.body.userIds.filter((id: unknown): id is string => typeof id === 'string') : []
    const added = requested.filter((id) => !conversation.memberIds.includes(id))
    if (conversation.memberIds.length + added.length > 50) throw invalid('userIds')
    if (added.some((id) => !getDb().users.some((item) => item.id === id && item.status === 'active'))) throw invalid('userIds')
    for (const id of added) {
      conversation.memberIds.push(id)
      conversation.leftIds = conversation.leftIds?.filter((left) => left !== id)
      readState()[unreadKey(conversation.id, id)] = lastMessageId(conversation)
    }
    persist()
    return conversationView(conversation, user)
  })
  route('DELETE', `${chatApi}/conversations/:id/members/:userId`, (ctx) => {
    const { user, conversation } = open(ctx)
    if (conversation.kind === 'class') throw forbidden()
    const target = ctx.params.userId ?? ''
    if (target !== user.id && (conversation.kind !== 'group' || conversation.createdBy !== user.id && !rolePermissions(user.roles).includes('chat.moderate'))) throw forbidden()
    const index = conversation.memberIds.indexOf(target)
    if (index < 0) throw missing()
    conversation.memberIds.splice(index, 1)
    conversation.leftIds = [...(conversation.leftIds ?? []), target]
    delete readState()[unreadKey(conversation.id, target)]
    if (!conversation.memberIds.length) {
      conversationList().splice(conversationList().indexOf(conversation), 1)
      getDb().chat = messages().filter((message) => message.conversationId !== conversation.id)
    }
    persist()
    return status(204)
  })
  route('POST', `${chatApi}/conversations/:id/leave`, (ctx) => {
    const { user, conversation } = open(ctx)
    if (conversation.kind === 'class') throw forbidden()
    conversation.memberIds = conversation.memberIds.filter((id) => id !== user.id)
    conversation.leftIds = [...(conversation.leftIds ?? []), user.id]
    delete readState()[unreadKey(conversation.id, user.id)]
    if (!conversation.memberIds.length) {
      conversationList().splice(conversationList().indexOf(conversation), 1)
      getDb().chat = messages().filter((message) => message.conversationId !== conversation.id)
    }
    persist()
    return status(204)
  })
  route('POST', `${chatApi}/conversations/:id/read`, (ctx) => {
    const { user, conversation } = open(ctx)
    const upto = Number(ctx.body?.lastId)
    if (!Number.isSafeInteger(upto) || upto < 0) throw invalid('lastId')
    markRead(conversation.id, user.id, Math.min(upto, lastMessageId(conversation)))
    return status(204)
  })
  route('GET', `${chatApi}/conversations/:id/messages`, (ctx) => {
    const { conversation } = open(ctx)
    const before = ctx.query.before === undefined ? undefined : Number(ctx.query.before)
    const limit = Number(ctx.query.limit ?? 50)
    if (before !== undefined && (!Number.isSafeInteger(before) || before < 1) || !Number.isInteger(limit) || limit < 1 || limit > 100) throw invalid('limit')
    const options = conversationMessages(conversation).filter((message) => before === undefined || message.id < before)
    const items = options.slice(-limit).map(({ clientId: _, conversationId: __, ...message }) => message)
    return { items, before: options.length > limit ? items[0]!.id : null }
  })
  route('POST', `${chatApi}/conversations/:id/messages`, (ctx) => {
    const { conversation } = open(ctx)
    return sendMessage(ctx, conversation)
  })
  route('DELETE', `${chatApi}/conversations/:id/messages/:messageId`, (ctx) => {
    const { conversation } = open(ctx)
    return removeMessage(ctx, conversation)
  })
  route('GET', `${chatApi}/people`, (ctx) => {
    const user = need(ctx, 'chat.read')
    const term = text(ctx.query.q, 'q', 50).toLocaleLowerCase()
    return getDb().users
      .filter((item) => item.id !== user.id && item.status === 'active' && item.displayName.toLocaleLowerCase().includes(term))
      .sort((a, b) => a.displayName.localeCompare(b.displayName))
      .slice(0, 50)
      .map((item) => ({ id: item.id, displayName: item.displayName }))
  })

  route('GET', chat, (ctx) => {
    const { user } = accessible(ctx)
    void user
    const before = ctx.query.before === undefined ? undefined : Number(ctx.query.before)
    const limit = Number(ctx.query.limit ?? 50)
    if (before !== undefined && (!Number.isSafeInteger(before) || before < 1) || !Number.isInteger(limit) || limit < 1 || limit > 100) throw invalid('limit')
    const options = messages().filter((message) => !message.conversationId && (before === undefined || message.id < before))
    const items = options.slice(-limit).map(({ clientId: _, conversationId: __, ...message }) => message)
    return { items, before: options.length > limit ? items[0]!.id : null }
  })
  route('POST', chat, (ctx) => {
    need(ctx, 'chat.read', 'chat.send')
    enabled('chat')
    return sendMessage(ctx, classRoom())
  })
  route('DELETE', `${chat}/:id`, (ctx) => {
    need(ctx, 'chat.read')
    enabled('chat')
    return removeMessage(ctx, classRoom())
  })
}
