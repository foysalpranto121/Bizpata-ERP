import type { Customer } from './masters'
import type { IsoDate, Named, Poisha } from './common'

// FR-CRM-01 to 10

export type LeadPurpose = 'new_lead' | 'callback' | 'urgent_draft' | 'dispatch_call' | 'delivery_call' | 'sample_followup' | 'complaint' | 'guide'
export type LeadType = 'farmer' | 'dealer' | 'bulk_buyer'
export type LeadStage = 'new' | 'contacted' | 'interested' | 'quoted' | 'ordered' | 'delivered' | 'paid' | 'repeat' | 'lost'
export type CallResult = 'answered' | 'missed' | 'busy' | 'no_answer'
export type CallMood = 'happy' | 'annoyed' | 'neutral'

export interface Lead {
  id: string
  name: string
  phone: string
  type: LeadType
  purpose: LeadPurpose
  stage: LeadStage
  owner: Named
  nextOn: IsoDate | null
  overdue: boolean
  district: string
  lostReason: string | null
  customer: Named | null
  note: string
  createdAt: string
}

export interface LeadInput {
  name: string
  phone: string
  type: LeadType
  purpose: LeadPurpose
  ownerId: string
  nextOn: IsoDate
  districtId: string
  note: string
}

export interface Call {
  id: string
  at: string
  direction: 'in' | 'out'
  customer: Named | null
  phone: string
  officer: string
  result: CallResult
  mood: CallMood
  seconds: number
  recording: boolean
  summary: string
  wants: string | null
}

export interface WrapUpInput {
  customerId: string
  result: CallResult
  mood: CallMood
  summary: string
  leadStage?: LeadStage
  lostReason?: string
  nextOn?: IsoDate
  askedFor?: string
}

/** Everything the call screen shows about one customer (FR-CRM-01, 02). */
export interface CustomerScreen {
  customer: Customer
  orders: Array<{ id: string; number: string; date: IsoDate; total: Poisha; status: string }>
  daysSinceLastOrder: number | null
  packetsTaken: number
  packetsReturned: number
  courier: { delivered: number; refused: number }
  askedNotBought: string[]
  samples: Array<{ item: string; date: IsoDate; reported: boolean }>
  suggestions: Array<{ kind: 'seasonal' | 'similar' | 'pattern' | 'campaign'; text: string }>
  campaign: { name: string; points: string[] } | null
  calls: Call[]
  openLead: Lead | null
}

export interface MyDayItem {
  id: string
  kind: 'call' | 'follow_up' | 'callback'
  customer: Named
  phone: string
  reason: string
  due: string
  status: 'todo' | 'done' | 'not_called' | 'no_answer'
}

export interface CallingList {
  id: string
  name: string
  filters: string
  brief: { say: string; collect: string }
  total: number
  done: number
  officers: Array<{ name: string; total: number; done: number }>
  createdAt: string
  status: 'active' | 'done'
}

export interface CallingListInput {
  name: string
  districtIds: string[]
  categories: string[]
  levels: string[]
  cropId: string
  lastOrderBefore: IsoDate | ''
  bestTime: string
  say: string
  collect: string
  officerIds: string[]
  useAi: boolean
}

export interface Campaign {
  id: string
  name: string
  product: string
  from: IsoDate
  to: IsoDate
  districts: string[]
  points: string[]
  status: 'active' | 'upcoming' | 'closed'
  results: Array<{ officer: string; calls: number; orders: number; amount: Poisha }>
}

export interface CampaignInput {
  name: string
  product: string
  from: IsoDate
  to: IsoDate
  districtIds: string[]
  points: string[]
}

export interface CallReport {
  day: IsoDate
  totals: { calls: number; answered: number; missed: number; orders: number; overdueLeads: number; missedCallbacks: number }
  officers: Array<{ officer: string; calls: number; answered: number; talkMinutes: number; orders: number; overdue: number }>
  alerts: Array<{ kind: string; text: string; at: string }>
  recordings: Call[]
}
