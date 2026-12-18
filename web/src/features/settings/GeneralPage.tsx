import { useQuery, useQueryClient } from '@tanstack/react-query'
import { History, Plus, RotateCcw, Save, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { platformApi } from '@/api/endpoints'
import type { Settings } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { buttonClass } from '@/components/buttonClass'
import { Card } from '@/components/Card'
import { FormGrid, MoneyField, TextAreaField, TextField } from '@/components/form'
import { QueryState } from '@/components/QueryState'
import { ReasonDialog } from '@/components/ReasonDialog'
import { Skeleton } from '@/components/Skeleton'
import { labelClass } from '@/components/styles'
import { useToast } from '@/components/toast'
import { useI18n, type I18n } from '@/i18n/context'
import { comparePoisha, parseTakaInput, poishaToInput, toAsciiDigits } from '@/i18n/format'
import type { MessageKey } from '@/i18n/messages'
import { Note } from '../common/ui'
import { isLink, SETTINGS_KEY, useSettings, wholeIn } from './settings'

const LINKS = ['bkash', 'nagad', 'sslcommerz', 'banglaQr'] as const
type LinkKey = (typeof LINKS)[number]
const LINK_LABEL: Record<LinkKey, MessageKey> = { bkash: 'set.link.bkash', nagad: 'set.link.nagad', sslcommerz: 'set.link.sslcommerz', banglaQr: 'set.link.banglaQr' }
const MAX_TIERS = 5
/** The same limits the server checks. */
const RANGE = { staleDraftDays: [1, 30], unlinkedAdvanceDays: [1, 60], otpMinutes: [1, 30], visitRadiusM: [20, 2000] } as const
type WholeKey = keyof typeof RANGE

interface Draft {
  companyName: string
  companyAddress: string
  invoiceFooter: string
  advanceGoodHistory: string
  advanceWeakMinimum: string
  tiers: Array<{ above: string; minimum: string }>
  staleDraftDays: string
  unlinkedAdvanceDays: string
  otpMinutes: string
  visitRadiusM: string
  invoiceLinkBase: string
  links: Record<LinkKey, string>
}

type FieldId = Exclude<keyof Draft, 'tiers' | 'links'> | 'advanceTiers' | LinkKey

/** Every setting, in the order the list of changes shows them. */
const FIELDS: ReadonlyArray<readonly [FieldId, MessageKey]> = [
  ['companyName', 'set.companyName'],
  ['companyAddress', 'set.companyAddress'],
  ['invoiceFooter', 'set.invoiceFooter'],
  ['advanceGoodHistory', 'set.goodHistory'],
  ['advanceWeakMinimum', 'set.weakHistory'],
  ['advanceTiers', 'set.tiers'],
  ['staleDraftDays', 'set.staleDraftDays'],
  ['unlinkedAdvanceDays', 'set.unlinkedAdvanceDays'],
  ['otpMinutes', 'set.otpMinutes'],
  ['visitRadiusM', 'set.visitRadius'],
  ['invoiceLinkBase', 'set.invoiceLink'],
  ['bkash', 'set.link.bkash'],
  ['nagad', 'set.link.nagad'],
  ['sslcommerz', 'set.link.sslcommerz'],
  ['banglaQr', 'set.link.banglaQr'],
]

const toDraft = (s: Settings): Draft => ({
  companyName: s.companyName,
  companyAddress: s.companyAddress,
  invoiceFooter: s.invoiceFooter,
  advanceGoodHistory: poishaToInput(s.advanceGoodHistory),
  advanceWeakMinimum: poishaToInput(s.advanceWeakMinimum),
  tiers: s.advanceTiers.map((x) => ({ above: poishaToInput(x.above), minimum: poishaToInput(x.minimum) })),
  staleDraftDays: String(s.staleDraftDays),
  unlinkedAdvanceDays: String(s.unlinkedAdvanceDays),
  otpMinutes: String(s.otpMinutes),
  visitRadiusM: String(s.visitRadiusM),
  invoiceLinkBase: s.invoiceLinkBase,
  links: { ...s.paymentLinks },
})

/** One comparable text per setting, so "200" and "200.00" are no change. */
function norm(d: Draft, f: FieldId): string {
  switch (f) {
    case 'advanceGoodHistory':
    case 'advanceWeakMinimum':
      return parseTakaInput(d[f]) ?? d[f].trim()
    case 'advanceTiers':
      return d.tiers.map((x) => `${parseTakaInput(x.above) ?? x.above.trim()}:${parseTakaInput(x.minimum) ?? x.minimum.trim()}`).join('|')
    case 'staleDraftDays':
    case 'unlinkedAdvanceDays':
    case 'otpMinutes':
    case 'visitRadiusM':
      return toAsciiDigits(d[f]).trim()
    case 'bkash':
    case 'nagad':
    case 'sslcommerz':
    case 'banglaQr':
      return d.links[f].trim()
    default:
      return d[f].trim()
  }
}

/** A setting as a person reads it, for the before → after list. */
function shown(d: Draft, f: FieldId, { t, fmt }: I18n): string {
  const taka = (text: string) => {
    const p = parseTakaInput(text)
    return p === null ? text : fmt.money(p)
  }
  switch (f) {
    case 'advanceGoodHistory':
    case 'advanceWeakMinimum':
      return taka(d[f])
    case 'advanceTiers':
      return d.tiers.length ? d.tiers.map((x) => t('set.tierShort', { above: taka(x.above), minimum: taka(x.minimum) })).join('; ') : t('set.noTiers')
    case 'staleDraftDays':
    case 'unlinkedAdvanceDays':
      return t('set.nDays', { n: Number(toAsciiDigits(d[f])) })
    case 'otpMinutes':
      return t('set.nMinutes', { n: Number(toAsciiDigits(d[f])) })
    case 'visitRadiusM':
      return t('set.nMetres', { n: Number(toAsciiDigits(d[f])) })
    case 'bkash':
    case 'nagad':
    case 'sslcommerz':
    case 'banglaQr':
      return d.links[f].trim() || '—'
    default:
      return d[f].trim() || '—'
  }
}

/** The settings to send, or the field errors that stop the save. */
function parse(d: Draft, t: I18n['t']): { value: Settings | null; errors: Partial<Record<string, string>> } {
  const errors: Partial<Record<string, string>> = {}
  const amount = (key: string, text: string, positive: boolean): string => {
    const p = parseTakaInput(text)
    if (p === null || p.startsWith('-') || (positive && p === '0')) {
      errors[key] = t(positive ? 'set.err.amountPositive' : 'set.err.amount')
      return '0'
    }
    return p
  }
  const whole = (key: WholeKey): number => {
    const [min, max] = RANGE[key]
    const n = wholeIn(d[key], min, max)
    if (n === null) errors[key] = t('set.err.range', { min, max })
    return n ?? min
  }
  if (d.companyName.trim().length < 3) errors.companyName = t('set.err.companyName')
  const good = amount('advanceGoodHistory', d.advanceGoodHistory, false)
  const weak = amount('advanceWeakMinimum', d.advanceWeakMinimum, false)
  const tiers = d.tiers.map((x, i) => ({ above: amount(`tier${i}.above`, x.above, true), minimum: amount(`tier${i}.minimum`, x.minimum, true) }))
  tiers.forEach((x, i) => {
    const prev = tiers[i - 1]
    if (prev && !errors[`tier${i}.above`] && !errors[`tier${i - 1}.above`] && comparePoisha(x.above, prev.above) <= 0) errors[`tier${i}.above`] = t('set.err.tierOrder')
    if (!errors[`tier${i}.above`] && !errors[`tier${i}.minimum`] && comparePoisha(x.minimum, x.above) > 0) errors[`tier${i}.minimum`] = t('set.err.tierMax')
  })
  if (!isLink(d.invoiceLinkBase)) errors.invoiceLinkBase = t('set.err.link')
  for (const k of LINKS) if (d.links[k].trim() && !isLink(d.links[k])) errors[k] = t('set.err.link')
  const value: Settings = {
    companyName: d.companyName.trim(),
    companyAddress: d.companyAddress.trim(),
    invoiceFooter: d.invoiceFooter.trim(),
    advanceGoodHistory: good,
    advanceWeakMinimum: weak,
    advanceTiers: tiers,
    staleDraftDays: whole('staleDraftDays'),
    unlinkedAdvanceDays: whole('unlinkedAdvanceDays'),
    otpMinutes: whole('otpMinutes'),
    visitRadiusM: whole('visitRadiusM'),
    invoiceLinkBase: d.invoiceLinkBase.trim(),
    paymentLinks: { bkash: d.links.bkash.trim(), nagad: d.links.nagad.trim(), sslcommerz: d.links.sslcommerz.trim(), banglaQr: d.links.banglaQr.trim() },
  }
  return { value: Object.keys(errors).length ? null : value, errors }
}

/**
 * Company details for invoices, advance rules (FR-SAL-08), the days and minutes other screens
 * work by, and the links customers get (FR-PLT-10). Every save names its reason in the change
 * log (FR-PLT-05).
 */
export function GeneralPage() {
  const settings = useSettings()
  return (
    <QueryState query={settings} skeleton={<Skeleton className="h-[560px] rounded-2xl" />}>
      {(saved) => <SettingsForm saved={saved} />}
    </QueryState>
  )
}

function SettingsForm({ saved }: { saved: Settings }) {
  const i18n = useI18n()
  const { t } = i18n
  const { can } = useAuth()
  const toast = useToast()
  const queryClient = useQueryClient()
  const canEdit = can(PERM.editSettings)
  const [draft, setDraft] = useState(() => toDraft(saved))
  const [tried, setTried] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const base = toDraft(saved)
  const changed = FIELDS.filter(([f]) => norm(draft, f) !== norm(base, f))
  const { value, errors } = parse(draft, t)
  const err = (key: string) => (tried ? errors[key] : undefined)
  const set = (key: Exclude<keyof Draft, 'tiers' | 'links'>, v: string) => setDraft((d) => ({ ...d, [key]: v }))
  const setTier = (i: number, part: 'above' | 'minimum', v: string) => setDraft((d) => ({ ...d, tiers: d.tiers.map((x, j) => (j === i ? { ...x, [part]: v } : x)) }))
  const setLink = (k: LinkKey, v: string) => setDraft((d) => ({ ...d, links: { ...d.links, [k]: v } }))

  const trySave = () => {
    if (!canEdit || changed.length === 0) return
    setTried(true)
    if (value) setConfirming(true)
    // Errors show after this render; take the officer to the first one.
    else requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
  }
  const save = async (reason: string) => {
    if (!value) return
    const result = await platformApi.saveSettings({ ...value, reason })
    queryClient.setQueryData(SETTINGS_KEY, result)
    void queryClient.invalidateQueries({ queryKey: ['changes'] })
    setDraft(toDraft(result))
    setTried(false)
    toast.success(t('set.saved', { count: changed.length }))
  }

  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        trySave()
      }}
      className="flex flex-col gap-4"
    >
      {!canEdit && <Note>{t('set.readOnly')}</Note>}
      <fieldset disabled={!canEdit} className="grid min-w-0 items-start gap-4 xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          <Card title={t('set.company')} description={t('set.companyHint')}>
            <FormGrid>
              <TextField label={t('set.companyName')} value={draft.companyName} onChange={(v) => set('companyName', v)} error={err('companyName')} required maxLength={80} className="sm:col-span-2" />
              <TextField label={t('set.companyAddress')} value={draft.companyAddress} onChange={(v) => set('companyAddress', v)} maxLength={160} className="sm:col-span-2" />
              <TextAreaField label={t('set.invoiceFooter')} value={draft.invoiceFooter} onChange={(v) => set('invoiceFooter', v)} rows={2} maxLength={200} hint={t('set.invoiceFooterHint')} className="sm:col-span-2" />
            </FormGrid>
          </Card>

          <Card title={t('set.links')} description={t('set.linksHint')}>
            <FormGrid>
              <TextField
                label={t('set.invoiceLink')}
                value={draft.invoiceLinkBase}
                onChange={(v) => set('invoiceLinkBase', v)}
                error={err('invoiceLinkBase')}
                required
                autoComplete="off"
                hint={t('set.invoiceLinkHint', { example: `${draft.invoiceLinkBase.trim()}INV-2026-00231` })}
                className="sm:col-span-2"
              />
              {LINKS.map((k) => (
                <TextField key={k} label={t(LINK_LABEL[k])} value={draft.links[k]} onChange={(v) => setLink(k, v)} error={err(k)} placeholder="https://" autoComplete="off" />
              ))}
            </FormGrid>
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Card title={t('set.advance')} description={t('set.advanceHint')}>
            <div className="flex flex-col gap-3">
              <FormGrid>
                <MoneyField label={t('set.goodHistory')} value={draft.advanceGoodHistory} onChange={(v) => set('advanceGoodHistory', v)} error={err('advanceGoodHistory')} hint={t('set.goodHistoryHint')} />
                <MoneyField label={t('set.weakHistory')} value={draft.advanceWeakMinimum} onChange={(v) => set('advanceWeakMinimum', v)} error={err('advanceWeakMinimum')} hint={t('set.weakHistoryHint')} />
              </FormGrid>
              <div className="flex flex-col gap-2">
                <p className={labelClass}>{t('set.tiers')}</p>
                {draft.tiers.map((x, i) => (
                  <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-2">
                    <MoneyField label={t('set.tierAbove')} value={x.above} onChange={(v) => setTier(i, 'above', v)} error={err(`tier${i}.above`)} />
                    <MoneyField label={t('set.tierMinimum')} value={x.minimum} onChange={(v) => setTier(i, 'minimum', v)} error={err(`tier${i}.minimum`)} />
                    <Button
                      variant="ghost"
                      className="mt-5 h-9 w-9 px-0"
                      aria-label={t('set.removeTier', { n: i + 1 })}
                      onClick={() => setDraft((d) => ({ ...d, tiers: d.tiers.filter((_, j) => j !== i) }))}
                    >
                      <Trash2 aria-hidden className="size-4" />
                    </Button>
                  </div>
                ))}
                {draft.tiers.length === 0 && <p className="text-xs text-ink-3">{t('set.noTiers')}</p>}
                {canEdit && draft.tiers.length < MAX_TIERS && (
                  <Button variant="outline" size="sm" className="self-start" onClick={() => setDraft((d) => ({ ...d, tiers: [...d.tiers, { above: '', minimum: '' }] }))}>
                    <Plus aria-hidden className="size-3.5" />
                    {t('set.addTier')}
                  </Button>
                )}
              </div>
              <RulesInWords draft={draft} />
            </div>
          </Card>

          <Card title={t('set.limits')} description={t('set.limitsHint')}>
            <FormGrid>
              <TextField label={t('set.staleDraftDays')} value={draft.staleDraftDays} onChange={(v) => set('staleDraftDays', v)} inputMode="numeric" suffix={t('set.unitDays')} error={err('staleDraftDays')} hint={t('set.staleDraftDaysHint')} />
              <TextField label={t('set.unlinkedAdvanceDays')} value={draft.unlinkedAdvanceDays} onChange={(v) => set('unlinkedAdvanceDays', v)} inputMode="numeric" suffix={t('set.unitDays')} error={err('unlinkedAdvanceDays')} hint={t('set.unlinkedAdvanceDaysHint')} />
              <TextField label={t('set.otpMinutes')} value={draft.otpMinutes} onChange={(v) => set('otpMinutes', v)} inputMode="numeric" suffix={t('set.unitMinutes')} error={err('otpMinutes')} hint={t('set.otpMinutesHint')} />
              <TextField label={t('set.visitRadius')} value={draft.visitRadiusM} onChange={(v) => set('visitRadiusM', v)} inputMode="numeric" suffix={t('set.unitMetres')} error={err('visitRadiusM')} hint={t('set.visitRadiusHint')} />
            </FormGrid>
          </Card>
        </div>
      </fieldset>

      {can(PERM.viewLogs) && <RecentChanges />}

      {canEdit && changed.length > 0 && (
        <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface/95 px-4 py-3 shadow-lg backdrop-blur">
          <p className="min-w-0 flex-1 text-[13px]">
            <span className="font-semibold">{t('set.unsaved', { count: changed.length })}</span>
            <span className="text-ink-2"> · {changed.map(([, label]) => t(label)).join(', ')}</span>
          </p>
          <Button
            variant="ghost"
            onClick={() => {
              setDraft(base)
              setTried(false)
            }}
          >
            <RotateCcw aria-hidden className="size-4" />
            {t('set.undo')}
          </Button>
          <Button type="submit">
            <Save aria-hidden className="size-4" />
            {t('set.save')}
          </Button>
        </div>
      )}

      <ReasonDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title={t('set.saveTitle', { count: changed.length })}
        description={t('set.saveHint')}
        confirmLabel={t('set.save')}
        onConfirm={save}
      >
        <ul className="flex max-h-64 flex-col gap-2 overflow-y-auto text-[13px]">
          {changed.map(([f, label]) => (
            <li key={f} className="rounded-xl border border-line px-3 py-2">
              <p className="text-xs font-semibold text-ink-2">{t(label)}</p>
              <p className="mt-0.5 break-words">
                <span className="text-ink-3 line-through decoration-ink-3/60">{shown(base, f, i18n)}</span>
                <span aria-hidden className="text-ink-3"> → </span>
                <span className="font-medium text-ink">{shown(draft, f, i18n)}</span>
              </p>
            </li>
          ))}
        </ul>
      </ReasonDialog>
    </form>
  )
}

/** The advance rules as one plain list, so a wrong step stands out before it is saved. */
function RulesInWords({ draft }: { draft: Draft }) {
  const { t, fmt } = useI18n()
  const taka = (text: string) => {
    const p = parseTakaInput(text)
    return p !== null && !p.startsWith('-') ? fmt.money(p) : null
  }
  const good = taka(draft.advanceGoodHistory)
  const weak = taka(draft.advanceWeakMinimum)
  const tiers = draft.tiers.flatMap((x) => {
    const above = taka(x.above)
    const minimum = taka(x.minimum)
    return above && minimum ? [{ above, minimum }] : []
  })
  return (
    <div className="rounded-xl bg-inset px-3 py-2.5 text-xs text-ink-2">
      <p className="font-semibold text-ink">{t('set.rulesTitle')}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        {good && <li>{t('set.ruleGood', { amount: good })}</li>}
        {weak && <li>{t('set.ruleWeak', { amount: weak })}</li>}
        {tiers.map((x, i) => (
          <li key={i}>{t('set.ruleTier', { above: x.above, minimum: x.minimum })}</li>
        ))}
        <li>{t('set.ruleCap')}</li>
      </ul>
    </div>
  )
}

/** The last few saves of these settings, from the change log (FR-PLT-05). */
function RecentChanges() {
  const { t, fmt } = useI18n()
  const query = useQuery({ queryKey: ['changes', 'settings-recent'], queryFn: () => platformApi.changes({ record: 'Settings', pageSize: 6 }) })
  return (
    <Card
      title={t('set.recent')}
      actions={
        <Link to="/settings/activity?tab=changes&record=Settings" className={buttonClass('outline', 'sm')}>
          <History aria-hidden className="size-3.5" />
          {t('set.allChanges')}
        </Link>
      }
    >
      <QueryState query={query} skeleton={<Skeleton className="h-24" />}>
        {(page) =>
          page.items.length === 0 ? (
            <p className="text-xs text-ink-3">{t('set.noChanges')}</p>
          ) : (
            <ul className="divide-y divide-line text-[13px]">
              {page.items.map((c) => (
                <li key={c.id} className="grid gap-1 py-2 sm:grid-cols-[170px_minmax(0,1fr)]">
                  <span className="text-xs text-ink-3">
                    <span className="tabular">{fmt.dateTime(c.at)}</span>
                    <span className="block">{c.who}</span>
                  </span>
                  <span className="min-w-0 break-words">
                    <span className="font-semibold">{c.field}</span>: <span className="text-ink-3 line-through decoration-ink-3/60">{c.before}</span>
                    <span aria-hidden className="text-ink-3"> → </span>
                    {c.after}
                    <span className="block text-xs text-ink-2">“{c.why}”</span>
                  </span>
                </li>
              ))}
            </ul>
          )
        }
      </QueryState>
    </Card>
  )
}
