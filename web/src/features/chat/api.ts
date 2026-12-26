import { del, get, patch, post } from '@/shared/api/client'

export type ConversationKind = 'class' | 'direct' | 'group'

export interface Message {
  id: number
  senderId: string
  senderName: string
  body: string
  sentAt: string
  deleted: boolean
}
export interface ChatPage { items: Message[]; before: number | null }

export interface Conversation {
  id: string
  kind: ConversationKind
  title: string
  createdBy: string
  memberIds: string[]
  memberNames: string[]
  lastId: number
  lastBody: string | null
  lastSender: string | null
  lastAt: string | null
  unread: number
}
export interface ConversationList { items: Conversation[] }
export interface Person { id: string; displayName: string }

const base = '/plugins/chat/api'
export const chatApi = {
  conversations: (signal?: AbortSignal) => get<ConversationList>(`${base}/conversations`, undefined, signal),
  conversation: (id: string, signal?: AbortSignal) => get<Conversation>(`${base}/conversations/${id}`, undefined, signal),
  messages: (id: string, before: number | undefined, signal?: AbortSignal) => get<ChatPage>(`${base}/conversations/${id}/messages`, { before }, signal),
  send: (id: string, clientId: string, body: string) => post<Message>(`${base}/conversations/${id}/messages`, { clientId, body }),
  remove: (id: string, messageId: number) => del(`${base}/conversations/${id}/messages/${messageId}`),
  read: (id: string, lastId: number) => post<void>(`${base}/conversations/${id}/read`, { lastId }),
  people: (q: string, signal?: AbortSignal) => get<Person[]>(`${base}/people`, { q }, signal),
  direct: (userId: string) => post<Conversation>(`${base}/conversations/direct`, { userId }),
  group: (title: string, memberIds: string[]) => post<Conversation>(`${base}/conversations/group`, { title, memberIds }),
  rename: (id: string, title: string) => patch<Conversation>(`${base}/conversations/${id}`, { title }),
  addMembers: (id: string, userIds: string[]) => post<Conversation>(`${base}/conversations/${id}/members`, { userIds }),
  removeMember: (id: string, userId: string) => del(`${base}/conversations/${id}/members/${userId}`),
  leave: (id: string) => post<void>(`${base}/conversations/${id}/leave`),
}
