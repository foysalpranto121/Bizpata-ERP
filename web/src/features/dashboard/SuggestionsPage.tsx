import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BellRing, Bot, FlaskConical, Megaphone, PhoneCall, Ship, Sparkles, Undo2, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { insightsApi } from '@/api/endpoints'
import { ApiError } from '@/api/client'
import type { AiChange, Suggestion, SuggestionKind } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { buttonClass } from '@/components/buttonClass'
import { ErrorCard } from '@/components/ErrorCard'
import { FormError, TextAreaField } from '@/components/form'
import { Skeleton } from '@/components/Skeleton'
import { StatusBadge } from '@/components/StatusBadge'
import { useToast } from '@/components/toast'
import { useI18n } from '@/i18n/context'
import { Note, Stack, Sub } from '../common/ui'

const ICON: Record<SuggestionKind, LucideIcon> = {
  import_now: Ship,
  push_before_end: Megaphone,
  retest_due: FlaskConical,
  remind_hype: BellRing,
  who_to_call: PhoneCall,
}

/**
 * Suggestions corner (FR-INS-02) and the AI assistant's set actions (FR-INS-03, 04, 06):
 * suggestions only point to the screen that acts; an AI change is previewed, applied by a
 * person, logged, and can be undone. The assistant runs on the company's own computer.
 */
export function SuggestionsPage() {
  const { t, lang } = useI18n()
  const { can } = useAuth()
  // The server writes suggestion text in the officer's language.
  const suggestions = useQuery({ queryKey: ['suggestions', lang], queryFn: insightsApi.suggestions })

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_440px]">
      <section className="card p-4">
        <Stack>
          <div>
            <h2 className="font-display text-lg font-bold">{t('sug.title')}</h2>
            <p className="text-xs text-ink-3">{t('sug.hint')}</p>
          </div>
          {suggestions.isLoading ? (
            <div className="grid gap-3 md:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-40" />
              ))}
            </div>
          ) : suggestions.error ? (
            <ErrorCard error={suggestions.error} onRetry={() => void suggestions.refetch()} retrying={suggestions.isFetching} />
          ) : suggestions.data?.length ? (
            <ul className="grid gap-3 md:grid-cols-2">
              {suggestions.data.map((s) => (
                <SuggestionCard key={s.id} item={s} />
              ))}
            </ul>
          ) : (
            <p className="py-8 text-center text-[13px] text-ink-3">{t('sug.empty')}</p>
          )}
        </Stack>
      </section>
      <Assistant allowed={can(PERM.manageSowing)} />
    </div>
  )
}

function SuggestionCard({ item }: { item: Suggestion }) {
  const { t, tk } = useI18n()
  const Icon = ICON[item.kind] ?? Sparkles
  return (
    <li className="tile flex flex-col gap-2 border-line bg-surface p-3">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-soft text-primary">
          <Icon aria-hidden className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="text-[11px] font-semibold tracking-wide text-ink-3 uppercase">{tk(`sug.kind.${item.kind}`)}</p>
          <p className="text-[13.5px] leading-snug font-semibold">{item.title}</p>
        </div>
      </div>
      <p className="text-[13px] text-ink-2">{item.text}</p>
      {item.facts.length > 0 && (
        <dl className="flex flex-wrap gap-1.5">
          {item.facts.map((f) => (
            <div key={f.label} className="rounded-lg bg-inset px-2 py-1 text-xs">
              <dt className="inline text-ink-3">{f.label}: </dt>
              <dd className="tabular inline font-semibold">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {item.link && (
        <Link to={item.link} className={buttonClass('outline', 'sm', 'mt-auto self-start')}>
          {t('sug.act')}
        </Link>
      )}
    </li>
  )
}

const EXAMPLES = ['ai.example1', 'ai.example2', 'ai.example3'] as const

function Assistant({ allowed }: { allowed: boolean }) {
  const { t } = useI18n()
  const toast = useToast()
  const client = useQueryClient()
  const [text, setText] = useState('')
  const changes = useQuery({ queryKey: ['ai-changes'], queryFn: insightsApi.aiChanges, enabled: allowed })
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['ai-changes'] })
    void client.invalidateQueries({ queryKey: ['sowing-windows'] })
    void client.invalidateQueries({ queryKey: ['approvals'] })
    void client.invalidateQueries({ queryKey: ['approvals-inbox'] })
  }
  const preview = useMutation({ mutationFn: insightsApi.preview, onSuccess: refresh })
  const apply = useMutation({
    mutationFn: insightsApi.apply,
    onSuccess: () => {
      toast.success(t('ai.appliedDone'))
      refresh()
    },
  })
  const undo = useMutation({
    mutationFn: insightsApi.undo,
    onSuccess: () => {
      toast.success(t('ai.undoneDone'))
      refresh()
    },
  })
  const off = [preview.error, apply.error, undo.error, changes.error].some((e) => e instanceof ApiError && e.code === 'AI_OFF')
  const current = preview.data ? (changes.data?.find((c) => c.id === preview.data.id) ?? preview.data) : null
  const others = (changes.data ?? []).filter((c) => c.id !== current?.id).slice(0, 6)

  return (
    <section className="card h-fit p-4">
      <Stack>
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-lilac text-[#5b45c4]">
            <Bot aria-hidden className="size-5" />
          </span>
          <div>
            <h2 className="font-display text-lg font-bold">{t('ai.title')}</h2>
            <p className="text-xs text-ink-3">{t('ai.hint')}</p>
          </div>
        </div>
        {!allowed ? (
          <Note>{t('ai.noRight')}</Note>
        ) : (
          <>
            {off && <Note tone="warn">{t('error.AI_OFF')}</Note>}
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (text.trim().length >= 5) preview.mutate(text.trim())
              }}
            >
              <TextAreaField label={t('ai.request')} value={text} onChange={setText} rows={3} placeholder={t('ai.placeholder')} />
              <div className="flex flex-wrap gap-1.5">
                <span className="text-xs text-ink-3">{t('ai.try')}</span>
                {EXAMPLES.map((k) => (
                  <button key={k} type="button" className="rounded-full border border-line px-2 py-0.5 text-xs text-ink-2 hover:bg-inset" onClick={() => setText(t(k))}>
                    {t(k)}
                  </button>
                ))}
              </div>
              <Button type="submit" className="self-end" disabled={preview.isPending || text.trim().length < 5}>
                <Sparkles aria-hidden className="size-4" />
                {preview.isPending ? t('ai.previewing') : t('ai.preview')}
              </Button>
              {preview.error && !off && <FormError error={preview.error} />}
            </form>
            {current && (
              <ChangeCard
                change={current}
                busy={apply.isPending || undo.isPending}
                onApply={() => apply.mutate(current.id)}
                onUndo={() => undo.mutate(current.id)}
                error={apply.error ?? undo.error}
              />
            )}
            {others.length > 0 && (
              <div>
                <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-3 uppercase">{t('ai.history')}</h3>
                <ul className="flex flex-col gap-2">
                  {others.map((c) => (
                    <li key={c.id}>
                      <ChangeCard change={c} compact busy={apply.isPending || undo.isPending} onApply={() => apply.mutate(c.id)} onUndo={() => undo.mutate(c.id)} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </Stack>
    </section>
  )
}

function ChangeCard({ change: c, compact, busy, onApply, onUndo, error }: { change: AiChange; compact?: boolean; busy: boolean; onApply: () => void; onUndo: () => void; error?: unknown }) {
  const { t, fmt } = useI18n()
  const [more, setMore] = useState(!compact)
  return (
    <div className="tile border-line bg-inset/50 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold">{c.summary}</p>
          <Sub>
            {c.by} · {fmt.dateTime(c.createdAt)}
            {c.appliedAt ? ` · ${t('ai.appliedAt', { time: fmt.dateTime(c.appliedAt) })}` : ''}
          </Sub>
        </div>
        <StatusBadge status={c.status} />
      </div>
      {compact && (
        <button type="button" className="mt-1 text-xs font-semibold text-primary hover:underline" onClick={() => setMore((v) => !v)} aria-expanded={more}>
          {more ? t('ai.less') : t('ai.more', { n: c.rows.length })}
        </button>
      )}
      {more && (
        <div className="mt-2 flex flex-col gap-2">
          <div className="overflow-x-auto rounded-lg border border-line bg-surface">
            <table className="w-full text-xs">
              <thead className="bg-inset text-[10.5px] font-semibold tracking-wide text-ink-3 uppercase">
                <tr>
                  <th scope="col" className="px-2 py-1.5 text-left">{t('ai.window')}</th>
                  <th scope="col" className="px-2 py-1.5 text-left">{t('f.before')}</th>
                  <th scope="col" className="px-2 py-1.5 text-left">{t('f.after')}</th>
                </tr>
              </thead>
              <tbody>
                {c.rows.map((r, i) => (
                  <tr key={i} className="border-t border-line align-top">
                    <td className="px-2 py-1.5 font-medium">{r.key}</td>
                    <td className="px-2 py-1.5 text-ink-3">{r.before}</td>
                    <td className="px-2 py-1.5">{r.after}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {c.effects.length > 0 && (
            <div className="text-xs">
              <p className="font-semibold text-ink-2">{t('ai.effects')}</p>
              <ul className="ml-4 list-disc text-ink-2">
                {c.effects.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </div>
          )}
          {c.warnings.map((w) => (
            <Note key={w} tone="warn">{w}</Note>
          ))}
        </div>
      )}
      {(c.status === 'previewed' || c.status === 'applied') && (
        <div className="mt-2 flex justify-end gap-2">
          {c.status === 'previewed' && (
            <Button size="sm" disabled={busy} onClick={onApply}>
              {t('ai.apply')}
            </Button>
          )}
          {c.status === 'applied' && (
            <Button size="sm" variant="outline" disabled={busy} onClick={onUndo}>
              <Undo2 aria-hidden className="size-4" />
              {t('ai.undo')}
            </Button>
          )}
        </div>
      )}
      {error ? <FormError error={error} className="mt-2" /> : null}
    </div>
  )
}
