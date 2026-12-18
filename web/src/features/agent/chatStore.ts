import { useSyncExternalStore } from 'react'
import type { AgentReply } from '@/api/types'
import type { Lang } from '@/i18n/format'

export interface ChatTurn {
  id: string
  who: 'me' | 'agent'
  text: string
  reply?: AgentReply
  /** The language the answer was written in, for reading it aloud. */
  lang?: Lang
  /** The question could not be answered; the turn offers to ask again. */
  failed?: { question: string; aiOff: boolean }
  /** Asked by voice, so the answer is read aloud. */
  byVoice?: boolean
}

/**
 * The conversation, kept in memory only and per person: a reload clears it and nothing is
 * stored in the browser. The server keeps every question and answer (FR-INS-05).
 */
const chats = new Map<string, ChatTurn[]>()
const listeners = new Set<() => void>()
const EMPTY: ChatTurn[] = []

const emit = () => listeners.forEach((listener) => listener())
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useChat(owner: string): ChatTurn[] {
  return useSyncExternalStore(subscribe, () => chats.get(owner) ?? EMPTY)
}

let serial = 0
export const turnId = () => `turn-${Date.now().toString(36)}-${(serial++).toString(36)}`

export const chatStore = {
  add(owner: string, ...turns: ChatTurn[]) {
    chats.set(owner, [...(chats.get(owner) ?? EMPTY), ...turns])
    emit()
  },
  remove(owner: string, id: string) {
    chats.set(owner, (chats.get(owner) ?? EMPTY).filter((turn) => turn.id !== id))
    emit()
  },
  clear(owner: string) {
    chats.delete(owner)
    emit()
  },
}
