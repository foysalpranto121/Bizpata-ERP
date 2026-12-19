/**
 * Colour family for every status word the API sends. A badge always shows the word too,
 * so meaning never rests on colour alone.
 */
export type StatusTone = 'good' | 'warn' | 'bad' | 'info' | 'neutral'

const TONES: Record<StatusTone, string[]> = {
  good: [
    'confirmed', 'approved', 'delivered', 'booked', 'open', 'finished', 'received', 'posted', 'reconciled', 'paid', 'done',
    'present', 'working', 'applied', 'imported', 'settled', 'in_use', 'answered', 'active', 'repeat', 'matched', 'happy', 'won',
    'in_season', 'on_track', 'resell',
  ],
  warn: [
    'waiting_stock', 'waiting_approval', 'pending', 'retrying', 'retest_due', 'partial', 'held', 'new', 'partly_received',
    'unpaid', 'unreconciled', 'submitted', 'leave', 'missing', 'running', 'quoted', 'interested', 'upcoming', 'busy', 'booking',
    'stale', 'stock_empty', 'overdue', 'review_due', 'late', 'expiring', 'no_answer', 'behind', 'due_soon',
  ],
  bad: [
    'cancelled', 'failed', 'stopped', 'recalled', 'declined', 'returned', 'absent', 'down', 'blocked', 'lost', 'missed',
    'scrapped', 'duplicate', 'annoyed', 'expired', 'refused', 'low_germination',
  ],
  info: [
    'printed', 'packed', 'sent', 'in_progress', 'contacted', 'lc_opened', 'shipped', 'at_port', 'released', 'ordered',
    'previewed', 'closed', 'typed', 'ai', 'not_called', 'rework',
  ],
  neutral: ['draft', 'waiting', 'todo', 'none', 'in_store', 'sold', 'off', 'undone', 'reversed', 'hidden', 'untested'],
}

const LOOKUP = new Map<string, StatusTone>(
  (Object.entries(TONES) as Array<[StatusTone, string[]]>).flatMap(([tone, words]) => words.map((w) => [w, tone] as const)),
)

export const statusTone = (status: string): StatusTone => LOOKUP.get(status) ?? 'neutral'

export const TONE_CLASS: Record<StatusTone, { badge: string; dot: string }> = {
  good: { badge: 'border-primary/25 bg-brand-soft text-primary', dot: 'bg-primary' },
  warn: { badge: 'border-amber/40 bg-warm text-[#8a5a00]', dot: 'bg-amber' },
  bad: { badge: 'border-danger/25 bg-danger/5 text-danger', dot: 'bg-danger' },
  info: { badge: 'border-violet/25 bg-lilac text-[#4c3bb0]', dot: 'bg-violet' },
  neutral: { badge: 'border-line bg-inset text-ink-2', dot: 'bg-ink-3' },
}
