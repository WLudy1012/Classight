import { get, patch, post } from '@/shared/api/client'
import type { Page } from '@/shared/api/types'

export const feedbackCategories = ['bug', 'feature', 'other'] as const
export const feedbackStatuses = ['new', 'in_progress', 'resolved', 'closed'] as const
export const feedbackFields = { title: 120, body: 4000, reply: 4000 }

export type FeedbackCategory = typeof feedbackCategories[number]
export type FeedbackStatus = typeof feedbackStatuses[number]

export interface FeedbackSummary {
  id: string
  authorId: string
  authorName: string
  category: FeedbackCategory
  title: string
  status: FeedbackStatus
  createdAt: string
  updatedAt: string
  version: number
}

export interface FeedbackReply {
  id: string
  authorName: string
  body: string
  createdAt: string
}

export interface FeedbackDetail extends FeedbackSummary {
  body: string
  replies: FeedbackReply[]
}

interface FeedbackQuery {
  page: number
  pageSize: number
  category?: FeedbackCategory
  status?: FeedbackStatus
}

export type FeedbackInput = Pick<FeedbackDetail, 'category' | 'title' | 'body'>
export type FeedbackUpdate = Pick<FeedbackDetail, 'status' | 'version'> & { reply?: string }

const listPath = (admin: boolean) => admin ? '/admin/feedback' : '/me/feedback'
const itemPath = (admin: boolean, id: string) => `${listPath(admin)}/${encodeURIComponent(id)}`

export const feedbackApi = {
  list: (admin: boolean, query: FeedbackQuery, signal?: AbortSignal) => get<Page<FeedbackSummary>>(listPath(admin), { ...query }, signal),
  detail: (admin: boolean, id: string, signal?: AbortSignal) => get<FeedbackDetail>(itemPath(admin, id), undefined, signal),
  create: (input: FeedbackInput) => post<FeedbackDetail>(listPath(false), input),
  update: (id: string, changes: FeedbackUpdate) => patch<FeedbackDetail>(itemPath(true, id), changes),
}
