import type { Page } from '@/shared/api'
import { get, patch, post, put } from '@/shared/api/client'

export type NoticeStatus = 'published' | 'withdrawn'
export interface Announcement {
  id: string
  title: string
  body: string
  authorId: string
  authorName: string
  pinned: boolean
  publishedAt: string
  updatedAt: string
  status: NoticeStatus
  version: number
}
export interface NoticeInput { title: string; body: string; pinned: boolean }
const path = '/plugins/announcements/api/notices'
export const announcementApi = {
  list: (scope: NoticeStatus, page: number, pageSize: number, signal?: AbortSignal, q?: string) => get<Page<Announcement>>(path, { scope, page, pageSize, q }, signal),
  read: (id: string, signal?: AbortSignal) => get<Announcement>(`${path}/${encodeURIComponent(id)}`, undefined, signal),
  publish: (input: NoticeInput, clientId: string) => post<Announcement>(path, { ...input, clientId }),
  edit: (notice: Announcement, input: NoticeInput) => put<Announcement>(`${path}/${notice.id}`, { ...input, version: notice.version }),
  status: (notice: Announcement, status: NoticeStatus) => patch<Announcement>(`${path}/${notice.id}/status`, { status, version: notice.version }),
}
