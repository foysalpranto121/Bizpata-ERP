/** Shared words, rules and helpers for the task, target and HR screens. */
import { useCallback } from 'react'
import { useSearchParams } from 'react-router'
import type { Asset, AttendanceStatus, Claim, Measure, Priority, Task, TaskStatus } from '@/api/types'
import type { StatusTone } from '@/components/statusTones'
import { addDays, todayInDhaka } from '@/i18n/format'

export const TASK_STATUSES: readonly TaskStatus[] = ['todo', 'in_progress', 'submitted', 'done']
export const PRIORITIES: readonly Priority[] = ['low', 'normal', 'high', 'urgent']
export const RECURRENCES: ReadonlyArray<Task['recurrence']> = ['none', 'daily', 'weekly', 'monthly', 'every_n']
export const MEASURES: readonly Measure[] = ['sales', 'packets', 'collected', 'calls', 'visits', 'new_customers', 'manual']
export const ATTENDANCE_STATUSES: readonly AttendanceStatus[] = ['present', 'absent', 'leave', 'missing']
export const CLAIM_STATUSES: ReadonlyArray<Claim['status']> = ['pending', 'approved', 'paid', 'declined']
export const ASSET_STATUSES: ReadonlyArray<Asset['status']> = ['in_use', 'in_store', 'sold', 'scrapped']
export const CLAIM_HEADS = ['Travel', 'Fuel', 'Mobile bill', 'Meals on field visit', 'Courier for samples', 'Office supplies']
export const ASSET_CATEGORIES = ['Computer', 'Printer', 'Phone', 'Vehicle', 'Packing', 'Store', 'Office']

/**
 * Claim heads and asset categories are stored in English; their labels follow the officer's
 * language. A word with no label of its own (typed elsewhere) shows as it is.
 */
export function storedLabel(i18n: { has: (key: string) => boolean; tk: (key: string) => string }, kind: 'claimHead' | 'assetCategory', word: string): string {
  const key = `enum.${kind}.${word.toLowerCase().replace(/[^a-z]+/g, '_')}`
  return i18n.has(key) ? i18n.tk(key) : word
}

export const PRIORITY_TONE: Record<Priority, StatusTone> = { low: 'neutral', normal: 'neutral', high: 'warn', urgent: 'bad' }

/** Money measures arrive in poisha; the others are plain counts. */
export const isMoneyMeasure = (m: Measure) => m === 'sales' || m === 'collected'

/**
 * What the signed-in person may do with a task (FR-TSK-01, 02): the owner works on it and
 * submits it; whoever gave it, or a head above who is not the owner, marks it done. Steps and
 * notes are open to all three.
 */
export function taskRights(task: Task, meId: string | undefined, canApprove: boolean) {
  const isOwner = task.owner.id === meId
  const isGiver = task.givenBy.id === meId
  const open = task.status !== 'done'
  return {
    isOwner,
    isGiver,
    mayWork: open && isOwner,
    mayClose: open && (isGiver || (canApprove && !isOwner)),
    mayTouch: open && (isOwner || isGiver || canApprove),
  }
}

/** The single next step a card offers; a task you gave yourself skips the check. */
export function nextMove(task: Task, rights: ReturnType<typeof taskRights>): TaskStatus | null {
  if (task.status === 'todo' && rights.mayWork) return 'in_progress'
  if (task.status === 'in_progress' && rights.mayWork && rights.isGiver) return 'done'
  if (task.status === 'in_progress' && rights.mayWork) return 'submitted'
  if (task.status === 'submitted' && rights.mayClose) return 'done'
  return null
}

/** When a recurring task is done, its one next occurrence falls here; missed days are skipped (FR-TSK-02). */
export function nextDue(task: Task): string | null {
  switch (task.recurrence) {
    case 'none':
      return null
    case 'daily':
      return addDays(task.due, 1)
    case 'weekly':
      return addDays(task.due, 7)
    case 'monthly':
      return addDays(task.due, 30)
    case 'every_n':
      return addDays(task.due, task.everyDays ?? 7)
  }
}

/** The Saturday that starts a day's week; weeks run Saturday to Friday (FR-TSK-04). */
export function weekStart(day: string): string {
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay()
  return addDays(day, -((dow + 1) % 7))
}

/** First and last day of a "YYYY-MM" month. */
export function monthRange(month: string): { from: string; to: string } {
  const from = `${month}-01`
  return { from, to: addDays(`${addDays(from, 32).slice(0, 7)}-01`, -1) }
}

/** "YYYY-MM" moved by whole months. */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + by, 1))
  return d.toISOString().slice(0, 7)
}

/** Minutes as "1:05" hours and minutes. */
export function hoursText(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
}

/** The month a screen shows, kept in ?month=YYYY-MM; this month when absent. */
export function useMonthParam() {
  const [params, setParams] = useSearchParams()
  const thisMonth = todayInDhaka().slice(0, 7)
  const raw = params.get('month') ?? ''
  const month = /^\d{4}-\d{2}$/.test(raw) && raw <= thisMonth ? raw : thisMonth
  const setMonth = useCallback(
    (next: string) =>
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev)
          if (next === thisMonth) p.delete('month')
          else p.set('month', next)
          return p
        },
        { replace: true },
      ),
    [setParams, thisMonth],
  )
  return [month, setMonth, thisMonth] as const
}

/** Saves text as a file on this computer; nothing leaves the browser. */
export function downloadText(fileName: string, text: string, type = 'text/csv;charset=utf-8') {
  const blob = new Blob([type.startsWith('text/csv') ? `\uFEFF${text}` : text], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  URL.revokeObjectURL(url)
}

/** One CSV cell, quoted when it holds a comma, quote or line break. */
export const csvCell = (value: string | number) => {
  const text = String(value)
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}
