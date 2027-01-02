import { get, post } from '@/shared/api/client'

export type Mode = 'block' | 'formula'
export interface Bank {
  id: string
  name: string
  count: number
  builtin: boolean
}
export interface Turn {
  kind: 'ask' | 'guess'
  text: string
  yes: boolean
}
export interface Round {
  id: string
  mode: Mode
  bankId: string
  bankName: string
  status: 'playing' | 'won' | 'revealed'
  answer: string | null
  turns: Turn[]
}
export interface GuessState {
  ready: boolean
  banks: Bank[]
  round: Round | null
}

const base = '/plugins/guess/api'
export const guessApi = {
  state: (mode: Mode, signal: AbortSignal) => get<GuessState>(base + '/state', { mode }, signal),
  start: (mode: Mode, bankId: string) => post<Round>(base + '/start', { mode, bankId }),
  ask: (id: string, question: string) => post<Round>(base + '/rounds/' + id + '/ask', { question }),
  guess: (id: string, answer: string) => post<Round>(base + '/rounds/' + id + '/guess', { answer }),
  giveUp: (id: string) => post<Round>(base + '/rounds/' + id + '/give-up'),
}
