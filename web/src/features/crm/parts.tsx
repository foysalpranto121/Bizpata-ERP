/** Pieces the call desk, my day and leads screens share (FR-CRM-03 to 05). */
import clsx from 'clsx'
import { ArrowDownLeft, ArrowUpRight, Mic, X } from 'lucide-react'
import { useId, useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '@/api/client'
import { crmApi } from '@/api/endpoints'
import type { Call, Lead, LeadInput, LeadPurpose, LeadStage, LeadType } from '@/api/types'
import { CheckboxField, FormGrid, SelectField, TextAreaField, TextField, type Option } from '@/components/form'
import { StatusBadge } from '@/components/StatusBadge'
import { labelClass } from '@/components/styles'
import { useI18n } from '@/i18n/context'
import { addDays, todayInDhaka } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { useAreaOptions, useMe, useStaffOptions } from '../common/lookups'
import { Note } from '../common/ui'
import { CRM_KEYS, LEAD_STAGES, LEAD_TYPES, OPEN_STAGES, PURPOSES, talkTime } from './crm'

/** One answer out of a few, as a row of pills (a radio group). */
export function ChoiceField<T extends string>({ label, value, onChange, options, error }: { label: string; value: T | ''; onChange: (value: T) => void; options: Array<{ value: T; label: string }>; error?: string }) {
  const id = useId()
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span id={id} className={labelClass}>
        {label}
      </span>
      <div role="radiogroup" aria-labelledby={id} aria-describedby={error ? `${id}-error` : undefined} className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            onClick={() => onChange(o.value)}
            className={clsx(
              'rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
              value === o.value ? 'border-primary bg-primary text-white' : 'border-line bg-surface text-ink-2 hover:border-ink-3/40 hover:text-ink',
              error && value !== o.value && 'border-danger/40',
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
      {error && (
        <p id={`${id}-error`} className="text-[11px] font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

/** Several choices from a long list (e.g. districts): pick one at a time, remove with the cross. */
export function PickMany({ label, options, value, onChange, placeholder, hint }: { label: string; options: Option[]; value: string[]; onChange: (value: string[]) => void; placeholder: string; hint?: string }) {
  const { t } = useI18n()
  const chosen = value.map((v) => options.find((o) => o.value === v) ?? { value: v, label: v })
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <SelectField label={label} value="" onChange={(v) => v && onChange([...value, v])} placeholder={placeholder} options={options.filter((o) => !value.includes(o.value))} hint={hint} />
      {chosen.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={label}>
          {chosen.map((o) => (
            <li key={o.value} className="inline-flex items-center gap-1 rounded-full border border-brand/30 bg-brand-soft py-0.5 pr-1 pl-2.5 text-xs font-semibold text-primary">
              {o.label}
              <button type="button" onClick={() => onChange(value.filter((v) => v !== o.value))} aria-label={`${t('common.remove')} ${o.label}`} className="rounded-full p-0.5 hover:bg-surface">
                <X aria-hidden className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** A few yes/no choices under one label (e.g. customer types). */
export function CheckGroup({ label, options, value, onChange }: { label: string; options: Option[]; value: string[]; onChange: (value: string[]) => void }) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={id} className="flex min-w-0 flex-col gap-1.5">
      <span id={id} className={labelClass}>
        {label}
      </span>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5">
        {options.map((o) => (
          <CheckboxField key={o.value} label={o.label} checked={value.includes(o.value)} onChange={(on) => onChange(on ? [...value, o.value] : value.filter((v) => v !== o.value))} />
        ))}
      </div>
    </div>
  )
}

/** Recent calls with result, mood, talk time and what was said (FR-CRM-03, 05). */
export function CallList({ calls, empty, showCustomer = false }: { calls: Call[]; empty: string; showCustomer?: boolean }) {
  const { t, tk, fmt } = useI18n()
  if (!calls.length) return <p className="py-3 text-[13px] text-ink-3">{empty}</p>
  return (
    <ul className="divide-y divide-line">
      {calls.map((c) => {
        const Icon = c.direction === 'in' ? ArrowDownLeft : ArrowUpRight
        return (
          <li key={c.id} className="flex gap-3 py-2.5">
            <span className={clsx('mt-0.5 grid size-7 shrink-0 place-items-center rounded-full', c.direction === 'in' ? 'bg-teal text-[#0f6b75]' : 'bg-lilac text-[#5b45c4]')} title={tk(`crm.dir.${c.direction}`)}>
              <Icon aria-hidden className="size-3.5" />
              <span className="sr-only">{tk(`crm.dir.${c.direction}`)}</span>
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
                <span className="tabular font-semibold text-ink">{showCustomer ? fmt.time(c.at) : fmt.dateTime(c.at)}</span>
                {showCustomer && (
                  <span className="font-semibold text-ink">
                    {c.customer?.name ?? '—'} <span className="tabular font-normal text-ink-3">{fmt.digits(c.phone)}</span>
                  </span>
                )}
                <span className="text-ink-2">{c.officer}</span>
                <StatusBadge status={c.result} />
                {c.mood !== 'neutral' && <StatusBadge status={c.mood} />}
                {c.result === 'answered' && <span className="tabular text-xs text-ink-3">{fmt.digits(talkTime(c.seconds))}</span>}
                {c.recording && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-ink-3">
                    <Mic aria-hidden className="size-3" />
                    {t('crm.recorded')}
                  </span>
                )}
              </div>
              {c.summary && <p className="mt-0.5 text-[13px] text-ink-2">{c.summary}</p>}
              {c.wants && <p className="mt-0.5 text-xs text-ink-3">{t('crm.wanted', { item: c.wants })}</p>}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

interface LeadFormProps {
  onClose: () => void
  /** The desk fills in the caller's number. */
  initialPhone?: string
  onDone?: (lead: Lead) => void
}

/** A new lead always has an owner and a next call date (FR-CRM-04). */
export function LeadForm({ onClose, initialPhone = '', onDone }: LeadFormProps) {
  const { t, tk } = useI18n()
  const me = useMe()
  const staff = useStaffOptions()
  const districts = useAreaOptions('district')
  const today = todayInDhaka()
  const [f, setF] = useState({ name: '', phone: initialPhone, type: 'farmer' as LeadType, purpose: 'new_lead' as LeadPurpose, ownerId: '', nextOn: today, districtId: '', note: '' })
  const [duplicate, setDuplicate] = useState<Lead | null>(null)
  const set = (patch: Partial<typeof f>) => setF((prev) => ({ ...prev, ...patch }))
  const ownerId = f.ownerId || me?.id || ''

  const submit = async () => {
    const input: LeadInput = { name: f.name.trim(), phone: f.phone.trim(), type: f.type, purpose: f.purpose, ownerId, nextOn: f.nextOn, districtId: f.districtId, note: f.note.trim() }
    try {
      return await crmApi.addLead(input)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'DUPLICATE') setDuplicate((error.details as { lead?: Lead } | null)?.lead ?? null)
      throw error
    }
  }

  return (
    <FormModal
      onClose={onClose}
      size="lg"
      title={t('lead.addTitle')}
      description={t('lead.addHint')}
      submitLabel={t('lead.add')}
      onSubmit={submit}
      success={(lead: Lead) => t('lead.added', { name: lead.name, owner: lead.owner.name })}
      invalidate={CRM_KEYS}
      onDone={onDone}
    >
      {({ errors }) => (
        <>
          {duplicate && (
            <Note tone="warn">
              {t('lead.duplicate', { name: duplicate.name, owner: duplicate.owner.name })}{' '}
              <Link to={`/crm/leads?open=${duplicate.id}`} className="font-semibold underline" onClick={onClose}>
                {t('lead.openIt')}
              </Link>
            </Note>
          )}
          <FormGrid>
            <TextField label={t('f.name')} value={f.name} onChange={(name) => set({ name })} error={errors.name} required autoFocus />
            <TextField label={t('f.phone')} type="tel" inputMode="tel" value={f.phone} onChange={(phone) => set({ phone })} error={errors.phone} required placeholder="01XXXXXXXXX" />
            <SelectField label={t('lead.type')} value={f.type} onChange={(v) => set({ type: v as LeadType })} options={LEAD_TYPES.map((v) => ({ value: v, label: tk(`enum.leadType.${v}`) }))} />
            <SelectField label={t('lead.purpose')} value={f.purpose} onChange={(v) => set({ purpose: v as LeadPurpose })} options={PURPOSES.map((v) => ({ value: v, label: tk(`enum.purpose.${v}`) }))} />
            <SelectField label={t('lead.owner')} value={ownerId} onChange={(v) => set({ ownerId: v })} options={staff} placeholder={t('common.choose')} error={errors.ownerId} required />
            <TextField label={t('lead.nextOn')} type="date" min={today} value={f.nextOn} onChange={(nextOn) => set({ nextOn })} error={errors.nextOn} required />
            <SelectField label={t('f.district')} value={f.districtId} onChange={(districtId) => set({ districtId })} options={districts} placeholder={t('common.choose')} error={errors.districtId} required />
          </FormGrid>
          <TextAreaField label={t('f.note')} value={f.note} onChange={(note) => set({ note })} rows={2} placeholder={t('lead.notePlaceholder')} />
        </>
      )}
    </FormModal>
  )
}

/** Moves a lead to another stage; lost needs a reason and open stages keep a next call (FR-CRM-04). */
export function MoveLeadDialog({ lead, initialStage, onClose }: { lead: Lead; initialStage?: LeadStage; onClose: () => void }) {
  const { t, tk } = useI18n()
  const today = todayInDhaka()
  const [stage, setStage] = useState<LeadStage>(initialStage ?? lead.stage)
  const [nextOn, setNextOn] = useState(lead.nextOn && lead.nextOn >= today ? lead.nextOn : addDays(today, 1))
  const [lostReason, setLostReason] = useState('')
  const open = OPEN_STAGES.includes(stage)
  return (
    <FormModal
      onClose={onClose}
      title={t('lead.moveTitle', { name: lead.name })}
      description={t('lead.moveHint', { stage: tk(`status.${lead.stage}`) })}
      submitLabel={t('lead.move')}
      variant={stage === 'lost' ? 'danger' : 'primary'}
      onSubmit={() => crmApi.moveLead(lead.id, stage, { nextOn: open ? nextOn : undefined, lostReason: stage === 'lost' ? lostReason.trim() : undefined })}
      success={(moved: Lead) => t('lead.moved', { name: moved.name, stage: tk(`status.${moved.stage}`) })}
      invalidate={CRM_KEYS}
    >
      {({ errors }) => (
        <>
          <SelectField label={t('lead.stage')} value={stage} onChange={(v) => setStage(v as LeadStage)} options={LEAD_STAGES.map((s) => ({ value: s, label: tk(`status.${s}`) }))} error={errors.stage} />
          {open && <TextField label={t('lead.nextOn')} type="date" min={today} value={nextOn} onChange={setNextOn} error={errors.nextOn} required hint={t('lead.nextHint')} />}
          {stage === 'lost' && <TextAreaField label={t('lead.lostReason')} value={lostReason} onChange={setLostReason} error={errors.lostReason} required rows={2} placeholder={t('lead.lostPlaceholder')} />}
          {!open && stage !== 'lost' && <Note>{t('lead.closedNote')}</Note>}
        </>
      )}
    </FormModal>
  )
}
