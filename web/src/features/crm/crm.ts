/** Word lists the call-centre screens share (FR-CRM-03 to 09). */
import type { CallMood, CallResult, LeadPurpose, LeadStage, LeadType } from '@/api/types'

export type Trade = 'retail' | 'wholesale'

/** Lists to reload after anything changes a call or a lead. */
export const CRM_KEYS = [['calls'], ['leads'], ['my-day'], ['crm-screen'], ['crm-report'], ['crm-lists'], ['campaigns']]
export const DESKS: readonly Trade[] = ['retail', 'wholesale']

/** Stages in the order a lead moves through them; lost can follow any open stage (FR-CRM-04). */
export const LEAD_STAGES: readonly LeadStage[] = ['new', 'contacted', 'interested', 'quoted', 'ordered', 'delivered', 'paid', 'repeat', 'lost']
/** Stages that still need a next call; they must have an owner and a date. */
export const OPEN_STAGES: readonly LeadStage[] = ['new', 'contacted', 'interested', 'quoted', 'ordered', 'delivered']
export const PURPOSES: readonly LeadPurpose[] = ['new_lead', 'callback', 'urgent_draft', 'dispatch_call', 'delivery_call', 'sample_followup', 'complaint', 'guide']
export const LEAD_TYPES: readonly LeadType[] = ['farmer', 'dealer', 'bulk_buyer']
export const RESULTS: readonly CallResult[] = ['answered', 'no_answer', 'busy', 'missed']
export const MOODS: readonly CallMood[] = ['happy', 'neutral', 'annoyed']

/** Talk time as m:ss. */
export function talkTime(seconds: number): string {
  const m = Math.floor(seconds / 60)
  return `${m}:${String(seconds % 60).padStart(2, '0')}`
}

/** The stage after this one, for the one-click "move on" button; none after paid, repeat or lost. */
export function nextStage(stage: LeadStage): LeadStage | null {
  if (stage === 'lost' || stage === 'repeat' || stage === 'paid') return null
  return LEAD_STAGES[LEAD_STAGES.indexOf(stage) + 1] ?? null
}
