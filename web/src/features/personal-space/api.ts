import { get, put } from '@/shared/api/client'

export const spaceModes = ['template', 'html', 'link'] as const
export const spaceTemplates = ['notebook', 'poster'] as const

export interface SpaceDraft {
  mode: (typeof spaceModes)[number]
  template: (typeof spaceTemplates)[number]
  title: string
  intro: string
  html: string | null
  destination: string | null
  isPublic: boolean
  version: number
}

export interface PersonalSpace extends SpaceDraft {
  userId: string
  username: string
  displayName: string
}

export interface SpaceSummary {
  userId: string
  username: string
  displayName: string
  title: string
  intro: string
  mode: SpaceDraft['mode']
  template: SpaceDraft['template']
  version: number
}

export const emptySpace: SpaceDraft = {
  mode: 'template', template: 'notebook', title: '', intro: '', html: null,
  destination: null, isPublic: false, version: 0,
}

/** Public personal pages are addressed by account name: /spaces/{username}. */
export const spacePath = (username: string) => `/spaces/${encodeURIComponent(username)}`
export const spaceApi = {
  mine: (signal?: AbortSignal) => get<PersonalSpace>('/me/space', undefined, signal),
  read: (id: string, signal?: AbortSignal) => get<PersonalSpace>(spacePath(id), undefined, signal),
  directory: (signal?: AbortSignal) => get<SpaceSummary[]>('/spaces', undefined, signal),
  save: (draft: SpaceDraft) => put<PersonalSpace>('/me/space', draft),
}

export function externalSpaceUrl(value: string | null): string | undefined {
  try {
    const url = new URL(value ?? '')
    if ((url.protocol === 'https:' || url.protocol === 'http:') && url.hostname && !url.username && !url.password) return url.href
  } catch { return undefined }
}
