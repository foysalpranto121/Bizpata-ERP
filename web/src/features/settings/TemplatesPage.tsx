import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Mail, MessageCircle, MessageSquareText, RotateCcw, Save } from 'lucide-react'
import { Fragment, useId, useRef, useState } from 'react'
import { platformApi } from '@/api/endpoints'
import type { MessageTemplate, Settings } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { Card } from '@/components/Card'
import { QueryState } from '@/components/QueryState'
import { Skeleton } from '@/components/Skeleton'
import { inputClass, labelClass } from '@/components/styles'
import { useAction } from '@/hooks/useAction'
import { useI18n } from '@/i18n/context'
import { addDays, formatDate, formatNumber, todayInDhaka, type Lang } from '@/i18n/format'
import { useOpenParam } from '../common/hooks'
import { Code, Note } from '../common/ui'
import { useSettings } from './settings'

const KEY = ['templates'] as const
/** The server refuses longer SMS templates. */
const SMS_LIMIT = 320
const CHANNEL_ICON = { sms: MessageSquareText, email: Mail, whatsapp: MessageCircle } as const
const VARIABLE = /\{([^{}\s]*)\}/g

/** Message templates with variables, edited by seniors (FR-MSG-02); sending is FR-MSG-01 and 03. */
export function TemplatesPage() {
  const query = useQuery({ queryKey: KEY, queryFn: platformApi.templates })
  return (
    <QueryState query={query} skeleton={<Skeleton className="h-[520px] rounded-2xl" />}>
      {(templates) => <TemplatesView templates={templates} />}
    </QueryState>
  )
}

function TemplatesView({ templates }: { templates: MessageTemplate[] }) {
  const { t, tk, has } = useI18n()
  const [open, setOpen] = useOpenParam()
  // Edits stay per template, so moving between templates loses nothing.
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const current = templates.find((x) => x.id === open) ?? templates[0]
  const name = (x: MessageTemplate) => (has(`tpl.name.${x.key}`) ? tk(`tpl.name.${x.key}`) : x.name)
  return (
    <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
      <nav aria-label={t('nav.settings.templates')} className="card flex flex-col gap-1 p-2">
        {templates.map((x) => {
          const Icon = CHANNEL_ICON[x.channel]
          const active = x.id === current?.id
          const dirty = drafts[x.id] !== undefined && drafts[x.id] !== x.body
          return (
            <button
              key={x.id}
              type="button"
              onClick={() => setOpen(x.id)}
              aria-current={active ? 'true' : undefined}
              className={clsx('flex items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors', active ? 'bg-brand-soft' : 'hover:bg-inset')}
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface text-ink-2 ring-1 ring-line">
                <Icon aria-hidden className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
                  {name(x)}
                  {dirty && (
                    <span className="size-1.5 shrink-0 rounded-full bg-amber" role="img" aria-label={t('tpl.unsavedDot')} title={t('tpl.unsavedDot')} />
                  )}
                </span>
                <span className="block text-[11px] text-ink-3">
                  {tk(`tpl.channel.${x.channel}`)} · {tk(`tpl.lang.${x.lang}`)}
                </span>
              </span>
            </button>
          )
        })}
      </nav>
      {current && (
        <Editor
          key={current.id}
          template={current}
          name={name(current)}
          draft={drafts[current.id] ?? current.body}
          onDraft={(body) => setDrafts((d) => ({ ...d, [current.id]: body }))}
          onSaved={() =>
            setDrafts((d) => {
              const next = { ...d }
              delete next[current.id]
              return next
            })
          }
        />
      )}
    </div>
  )
}

interface EditorProps {
  template: MessageTemplate
  name: string
  draft: string
  onDraft: (body: string) => void
  onSaved: () => void
}

function Editor({ template, name, draft, onDraft, onSaved }: EditorProps) {
  const { t, tk, has, fmt } = useI18n()
  const { can } = useAuth()
  const settings = useSettings()
  const queryClient = useQueryClient()
  const id = useId()
  const area = useRef<HTMLTextAreaElement>(null)
  const canEdit = can(PERM.templates)
  const unknown = [...new Set([...draft.matchAll(VARIABLE)].map((m) => m[1]).filter((v) => !template.variables.includes(v)))]
  const tooLong = template.channel === 'sms' && draft.length > SMS_LIMIT
  const tooShort = draft.trim().length < 5
  const dirty = draft !== template.body
  const values = sampleValues(template.lang, settings.data)
  const filled = draft.replace(VARIABLE, (all, v: string) => (template.variables.includes(v) ? (values[v] ?? all) : all))
  const sms = smsParts(filled)

  const save = useAction(() => platformApi.saveTemplate(template.id, draft), {
    success: t('tpl.saved', { name }),
    onSuccess: (result) => {
      queryClient.setQueryData<MessageTemplate[]>(KEY, (list) => list?.map((x) => (x.id === result.id ? result : x)))
      void queryClient.invalidateQueries({ queryKey: ['changes'] })
      onSaved()
    },
  })

  /** Puts {variable} where the cursor is, and leaves the cursor after it. */
  const insert = (variable: string) => {
    const el = area.current
    const token = `{${variable}}`
    const start = el?.selectionStart ?? draft.length
    const end = el?.selectionEnd ?? draft.length
    onDraft(draft.slice(0, start) + token + draft.slice(end))
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(start + token.length, start + token.length)
    })
  }

  const helpTone = unknown.length > 0 || tooShort ? 'font-medium text-danger' : 'text-ink-3'
  return (
    <Card
      title={name}
      description={
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <Code>{template.key}</Code>
          <span>
            {tk(`tpl.channel.${template.channel}`)} · {tk(`tpl.lang.${template.lang}`)} · {t('tpl.updated', { date: fmt.dateTime(template.updatedAt), name: template.updatedBy })}
          </span>
        </span>
      }
    >
      <div className="flex flex-col gap-4">
        {has(`tpl.use.${template.key}`) && <p className="text-[13px] text-ink-2">{tk(`tpl.use.${template.key}`)}</p>}
        {!canEdit && <Note>{t('tpl.readOnly')}</Note>}

        {canEdit && (
          <div className="flex flex-col gap-1.5">
            <p className={labelClass}>{t('tpl.insert')}</p>
            <div className="flex flex-wrap gap-1.5">
              {template.variables.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => insert(v)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-xs transition-colors hover:border-brand hover:bg-brand-soft"
                >
                  <code className="font-mono text-[11px] text-ink">{`{${v}}`}</code>
                  <span className="text-ink-2">{has(`tpl.var.${v}`) ? tk(`tpl.var.${v}`) : v}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-col gap-1">
          <label htmlFor={id} className={labelClass}>
            {t('tpl.body')}
          </label>
          <textarea
            id={id}
            ref={area}
            value={draft}
            onChange={(e) => onDraft(e.target.value)}
            readOnly={!canEdit}
            rows={template.channel === 'email' ? 9 : 5}
            lang={template.lang}
            aria-invalid={unknown.length > 0 || tooLong || tooShort}
            aria-describedby={`${id}-help`}
            className={clsx(inputClass, 'h-auto py-2 leading-relaxed')}
          />
          <div id={`${id}-help`} className="flex flex-wrap justify-between gap-2 text-[11px]">
            <span className={helpTone}>
              {unknown.length > 0 ? t('tpl.unknown', { list: unknown.map((v) => `{${v}}`).join(', ') }) : tooShort ? t('tpl.tooShort') : t('tpl.bodyHint')}
            </span>
            {template.channel === 'sms' && (
              <span className={clsx('tabular', tooLong ? 'font-medium text-danger' : 'text-ink-3')}>{t('tpl.count', { n: draft.length, max: SMS_LIMIT })}</span>
            )}
          </div>
        </div>

        <div>
          <p className={labelClass}>{t('tpl.preview')}</p>
          <div
            lang={template.lang}
            className={clsx(
              'mt-1.5 max-w-xl rounded-2xl border border-line px-4 py-3 text-[13px] leading-relaxed whitespace-pre-wrap break-words text-ink',
              template.channel === 'email' ? 'bg-surface' : 'rounded-bl-md bg-brand-soft/50',
            )}
          >
            {draft.split(/(\{[^{}\s]*\})/g).map((part, i) => {
              const m = /^\{([^{}\s]*)\}$/.exec(part)
              if (!m) return <Fragment key={i}>{part}</Fragment>
              if (!template.variables.includes(m[1])) return <span key={i} className="rounded bg-danger/10 px-0.5 text-danger">{part}</span>
              return (
                <mark key={i} className="rounded bg-brand-soft px-0.5 text-ink">
                  {values[m[1]] ?? part}
                </mark>
              )
            })}
          </div>
          <p className="mt-1.5 text-[11px] text-ink-3">
            {template.channel === 'sms' ? t('tpl.previewSms', { n: [...filled].length, parts: sms.parts }) : t('tpl.previewChars', { n: [...filled].length })}
            {template.channel === 'sms' && sms.unicode && ` ${t('tpl.unicodeNote')}`}
          </p>
        </div>

        <Note>{tk(`tpl.channelHint.${template.channel}`)}</Note>

        {canEdit && (
          <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-3">
            <Button variant="ghost" disabled={!dirty || save.isPending} onClick={() => onDraft(template.body)}>
              <RotateCcw aria-hidden className="size-4" />
              {t('set.undo')}
            </Button>
            <Button disabled={!dirty || save.isPending || unknown.length > 0 || tooLong || tooShort} onClick={() => save.mutate()}>
              <Save aria-hidden className="size-4" />
              {save.isPending ? t('common.saving') : t('tpl.save')}
            </Button>
          </div>
        )}
      </div>
    </Card>
  )
}

/** What a real message would hold, in the template's own language, so the preview reads true. */
function sampleValues(lang: Lang, s: Settings | undefined): Record<string, string> {
  const invoice = 'INV-2026-00231'
  return {
    customer_name: lang === 'bn' ? 'রহিম উদ্দিন' : 'Rahim Uddin',
    invoice_number: invoice,
    amount: formatNumber(1250, lang),
    due: formatNumber(3400, lang),
    invoice_link: `${s?.invoiceLinkBase ?? ''}${invoice}`,
    bkash_link: s?.paymentLinks.bkash || '—',
    nagad_link: s?.paymentLinks.nagad || '—',
    due_date: formatDate(addDays(todayInDhaka(), 7), lang),
    otp: '482913',
    minutes: formatNumber(s?.otpMinutes ?? 5, lang),
  }
}

/** About how many SMS a text takes: 160/153 characters in plain English, 70/67 once Bangla is in it. */
function smsParts(text: string): { parts: number; unicode: boolean } {
  const unicode = /[^\x20-\x7e\n\r]/.test(text)
  const length = [...text].length
  const [single, multi] = unicode ? [70, 67] : [160, 153]
  return { parts: length <= single ? 1 : Math.ceil(length / multi), unicode }
}
