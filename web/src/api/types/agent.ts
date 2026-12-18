/**
 * The MD's floating AI agent: a morning-brief review of every part of the business, a flow
 * diagram, and read-only chat with voice (FR-INS-05, FR-INS-06; FR-INS-09 "owner morning brief",
 * "AI chief-of-staff"). By rule it changes nothing (FR-INS-04): it answers and points to the
 * screen where a person acts. The server writes every sentence in the asker's language
 * (Accept-Language) and leaves out any part the asker may not see.
 */

/** The parts of the business the agent reviews, in the order seed moves through them. */
export type AgentArea =
  | 'purchase'
  | 'quality'
  | 'stock'
  | 'packing'
  | 'shown'
  | 'sales'
  | 'dispatch'
  | 'money'
  | 'crm'
  | 'sowing'
  | 'team'
  | 'system'

/** good: nothing to do · watch: keep an eye on it · act: needs a decision or action now. */
export type AgentTone = 'good' | 'watch' | 'act'

export interface AgentFact {
  label: string
  value: string
  tone?: AgentTone
}

export interface AgentAreaReview {
  area: AgentArea
  /** "off" while the module is switched off for repair (MODULE_OFF). */
  status: AgentTone | 'off'
  headline: string
  facts: AgentFact[]
  /** The screen with the details. */
  to: string
  /** A question the agent answers about this part. */
  ask: string
}

/** Something that needs the MD today, most urgent first. */
export interface AgentTodo {
  area: AgentArea
  tone: AgentTone
  title: string
  note: string
  to: string
}

/** One link of the business flow, drawn as an arrow in the diagram. */
export interface AgentFlow {
  from: AgentArea
  to: AgentArea
  count: number
  /** What the count means, e.g. "12 parcels wait for the courier". */
  label: string
  tone: AgentTone
}

export interface AgentReview {
  /** When the review was worked out (ISO time). */
  at: string
  /** One sentence, e.g. "3 things need you today." */
  headline: string
  todo: AgentTodo[]
  areas: AgentAreaReview[]
  flows: AgentFlow[]
}

export interface AgentBarItem {
  label: string
  value: number
  /** The value as the asker reads it, e.g. "৳১২,৫০০". */
  text: string
}

export type AgentBlock =
  | { kind: 'facts'; items: AgentFact[] }
  | { kind: 'bars'; title: string; items: AgentBarItem[] }
  | { kind: 'trend'; title: string; points: AgentBarItem[] }
  | { kind: 'list'; title: string; items: Array<{ title: string; note: string; to?: string; tone?: AgentTone }> }

export interface AgentQuestion {
  text: string
  /** The screen the asker is on, so "what about this screen?" has a meaning. */
  page?: string
}

export interface AgentReply {
  id: string
  at: string
  /** The part the answer is about; null for a general answer. */
  area: AgentArea | null
  text: string
  blocks: AgentBlock[]
  links: Array<{ label: string; to: string }>
  /** Questions worth asking next. */
  follow: string[]
}

/** Speech turned into text on the office AI computer. */
export interface AgentHeard {
  text: string
}
