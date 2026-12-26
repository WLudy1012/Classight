import type { Page } from '@/shared/api'
import { del, get, getBlob, post, put, uploadWithProgress } from '@/shared/api/client'

export interface ArticleSummary {
  id: string
  authorId: string
  authorName: string
  title: string
  summary: string
  updatedAt: string
  publishedAt: string | null
  version: number
}

export type ArticleFormat = 'text' | 'markdown' | 'html'
export interface BlogAttachment { id: string; name: string; contentType: string; size: number }
export interface BlogComment { id: string; authorId: string; authorName: string; body: string; createdAt: string }
export interface Article { info: ArticleSummary; body: string; format?: ArticleFormat; attachments?: BlogAttachment[] }
export interface ArticleInput { title: string; summary: string; body: string; published: boolean; version?: number; format?: ArticleFormat }

const path = '/plugins/blog/api/posts'
export const blogApi = {
  list: (scope: 'published' | 'mine', q: string, page: number, signal?: AbortSignal) => get<Page<ArticleSummary>>(path, { scope, q, page, pageSize: 12 }, signal),
  read: (id: string, signal?: AbortSignal) => get<Article>(`${path}/${id}`, undefined, signal),
  comments: (id: string, page: number, signal?: AbortSignal) => get<Page<BlogComment>>(`${path}/${id}/comments`, { page, pageSize: 20 }, signal),
  addComment: (id: string, body: string) => post<BlogComment>(`${path}/${id}/comments`, { body }),
  removeComment: (id: string, commentId: string) => del(`${path}/${id}/comments/${commentId}`),
  save: (id: string | undefined, input: ArticleInput) => id ? put<Article>(`${path}/${id}`, input) : post<Article>(path, input),
  remove: (item: ArticleSummary) => del(`${path}/${item.id}`, { query: { version: item.version } }),
  upload: (id: string, file: File, progress: (loaded: number, total: number) => void, signal?: AbortSignal) =>
    uploadWithProgress<BlogAttachment>(`${path}/${id}/attachments`, file, progress, signal),
  media: (id: string, attachmentId: string, signal?: AbortSignal) => getBlob(`${path}/${id}/attachments/${attachmentId}`, signal),
  removeAttachment: (id: string, attachmentId: string) => del(`${path}/${id}/attachments/${attachmentId}`),
}
