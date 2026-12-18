import type { UseQueryResult } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowUpRight, Download, Loader2, Mic, RotateCcw, SendHorizontal, Square, Volume2 } from 'lucide-react'
import { useEffect, useId, useRef, type FormEvent, type KeyboardEvent } from 'react'
import { Link, useLocation } from 'react-router'
import type { AgentReview } from '@/api/types'
import { useSession } from '@/auth/context'
import { buttonClass } from '@/components/buttonClass'
import { useI18n } from '@/i18n/context'
import { AgentBlocks } from './AgentBlocks'
import { AgentOrb } from './AgentOrb'
import { isPhone } from './areas'
import { chatStore, useChat, type ChatTurn } from './chatStore'
import type { useSpeechOut, VoiceControls } from './voice'

type Speech = ReturnType<typeof useSpeechOut>

interface ChatTabProps {
  owner: string
  review: UseQueryResult<AgentReview>
  pending: boolean
  draft: string
  onDraft: (text: string) => void
  onAsk: (question: string) => void
  onFollow: () => void
  /** A word about the microphone (blocked, nothing heard, …). */
  note: string | null
  voice: VoiceControls
  speech: Speech
}

/** Read-only chat with the ERP (FR-INS-05): typed or spoken questions, answers with figures. */
export function ChatTab({ owner, review, pending, draft, onDraft, onAsk, onFollow, note, voice, speech }: ChatTabProps) {
  const { t } = useI18n()
  const turns = useChat(owner)
  const log = useRef<HTMLDivElement>(null)

  // Keep the newest message in view.
  useEffect(() => {
    const el = log.current
    if (!el) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollTo({ top: el.scrollHeight, behavior: still ? 'auto' : 'smooth' })
  }, [turns.length, pending])

  return (
    <>
      <div ref={log} role="log" aria-label={t('agent.conversation')} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3">
        {turns.length === 0 ? (
          <Welcome review={review} onAsk={onAsk} disabled={pending} />
        ) : (
          <>
            <div className="mb-2 flex justify-end">
              <button type="button" onClick={() => chatStore.clear(owner)} disabled={pending} className={buttonClass('ghost', 'sm')}>
                <RotateCcw aria-hidden className="size-3.5" />
                {t('agent.newChat')}
              </button>
            </div>
            <ol className="grid gap-3">
              {turns.map((turn, i) =>
                turn.who === 'me' ? (
                  <Mine key={turn.id} turn={turn} />
                ) : (
                  <Theirs key={turn.id} turn={turn} last={i === turns.length - 1} pending={pending} onAsk={onAsk} onFollow={onFollow} speech={speech} />
                ),
              )}
              {pending && <Typing />}
            </ol>
          </>
        )}
      </div>
      {note && (
        <p role="status" className="mx-3 mb-2 rounded-xl border border-amber/40 bg-warm px-3 py-2 text-xs text-[#8a5a00]">
          {note}
        </p>
      )}
      <Composer draft={draft} onDraft={onDraft} onAsk={onAsk} pending={pending} voice={voice} />
    </>
  )
}

function Welcome({ review, onAsk, disabled }: { review: UseQueryResult<AgentReview>; onAsk: (q: string) => void; disabled: boolean }) {
  const { t } = useI18n()
  const { staff } = useSession()
  const { pathname } = useLocation()
  const pressing = (review.data?.areas ?? []).filter((a) => a.status === 'act' || a.status === 'watch').sort((a, b) => (a.status === b.status ? 0 : a.status === 'act' ? -1 : 1))
  const here = pathname !== '/' && !pathname.startsWith('/dashboard')
  const starters = [t('agent.q.brief'), ...pressing.slice(0, 3).map((a) => a.ask), ...(here ? [t('agent.q.here')] : [])]
  return (
    <div className="grid justify-items-center gap-3 px-2 py-6 text-center">
      <AgentOrb size={76} />
      <div>
        <p className="font-display text-base font-bold">{t('agent.welcome.title', { name: staff.name.split(' ')[0] })}</p>
        <p className="mt-1 text-xs text-ink-3">{t('agent.welcome.hint')}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-1.5">
        {starters.map((q) => (
          <Starter key={q} text={q} onAsk={onAsk} disabled={disabled} />
        ))}
      </div>
      <p className="max-w-xs text-[11px] text-ink-3">{t('agent.welcome.voice')}</p>
    </div>
  )
}

function Starter({ text, onAsk, disabled }: { text: string; onAsk: (q: string) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onAsk(text)}
      className="rounded-full border border-brand/40 bg-brand-soft/60 px-3 py-1.5 text-left text-xs font-medium text-primary transition-colors hover:bg-brand-soft disabled:opacity-50"
    >
      {text}
    </button>
  )
}

function Mine({ turn }: { turn: ChatTurn }) {
  const { t } = useI18n()
  return (
    <li className="flex justify-end">
      <p className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3 py-2 text-[13px] leading-relaxed text-white">
        {turn.byVoice && <Mic role="img" aria-label={t('agent.byVoice')} className="mr-1.5 -mt-0.5 inline size-3.5 opacity-80" />}
        {turn.text}
      </p>
    </li>
  )
}

interface TheirsProps {
  turn: ChatTurn
  last: boolean
  pending: boolean
  onAsk: (q: string) => void
  onFollow: () => void
  speech: Speech
}

function Theirs({ turn, last, pending, onAsk, onFollow, speech }: TheirsProps) {
  const { t } = useI18n()
  const { reply, failed, lang } = turn
  const readIn = reply && lang && speech.canSpeak(lang) ? lang : null
  return (
    <li className="grid gap-2">
      <div className="flex items-start gap-2">
        <AgentOrb size={26} className="mt-1" />
        <div className={clsx('min-w-0 flex-1 rounded-2xl rounded-tl-md border px-3 py-2.5', failed ? 'border-danger/25 bg-danger/5' : 'border-line bg-surface')}>
          <p className="text-[13px] leading-relaxed">{turn.text}</p>
          {failed && (
            <>
              {failed.aiOff && <p className="mt-1 text-xs text-ink-2">{t('agent.aiOffHint')}</p>}
              <button type="button" onClick={() => onAsk(failed.question)} disabled={pending} className={buttonClass('outline', 'sm', 'mt-2')}>
                <RotateCcw aria-hidden className="size-3.5" />
                {t('agent.askAgain')}
              </button>
            </>
          )}
          {reply && reply.blocks.length > 0 && (
            <div className="mt-2">
              <AgentBlocks blocks={reply.blocks} onFollow={onFollow} />
            </div>
          )}
          {reply && (reply.links.length > 0 || readIn) && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {reply.links.map((link) => (
                <Link key={link.to} to={link.to} onClick={onFollow} className={buttonClass('outline', 'sm')}>
                  {link.label}
                  <ArrowUpRight aria-hidden className="size-3.5" />
                </Link>
              ))}
              {readIn && (
                <button type="button" onClick={() => speech.speak(turn.text, readIn)} aria-label={t('agent.readThis')} title={t('agent.readThis')} className={buttonClass('ghost', 'sm', 'ml-auto px-2')}>
                  <Volume2 aria-hidden className="size-3.5" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      {last && reply && reply.follow.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pl-8">
          {reply.follow.map((q) => (
            <Starter key={q} text={q} onAsk={onAsk} disabled={pending} />
          ))}
        </div>
      )}
    </li>
  )
}

function Typing() {
  const { t } = useI18n()
  return (
    <li className="flex items-center gap-2">
      <AgentOrb size={26} mood="thinking" />
      <span className="flex gap-1 rounded-2xl rounded-tl-md border border-line bg-surface px-3 py-3">
        {[0, 1, 2].map((i) => (
          <span key={i} aria-hidden className="agent-dot size-1.5 rounded-full bg-ink-3" style={{ animationDelay: `${i * 0.15}s` }} />
        ))}
        <span className="sr-only">{t('agent.state.thinking')}</span>
      </span>
    </li>
  )
}

interface ComposerProps {
  draft: string
  onDraft: (text: string) => void
  onAsk: (q: string) => void
  pending: boolean
  voice: VoiceControls
}

function Composer({ draft, onDraft, onAsk, pending, voice }: ComposerProps) {
  const { t } = useI18n()
  const input = useRef<HTMLTextAreaElement>(null)
  const id = useId()
  const busy = voice.state !== 'idle'

  // On a computer the cursor waits in the box; on a phone that would cover the answers with the keyboard.
  useEffect(() => {
    if (!isPhone()) input.current?.focus()
  }, [])

  const submit = (e?: FormEvent) => {
    e?.preventDefault()
    if (draft.trim() && !pending && !busy) onAsk(draft)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e)
  }

  return (
    <form onSubmit={submit} className="flex items-end gap-2 border-t border-line p-3">
      <label htmlFor={id} className="sr-only">
        {t('agent.askLabel')}
      </label>
      <textarea
        id={id}
        ref={input}
        rows={1}
        maxLength={500}
        value={draft}
        readOnly={busy}
        onChange={(e) => onDraft(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={voice.state === 'listening' ? t('agent.state.listening') : t('agent.placeholder')}
        className="field-sizing-content max-h-32 min-h-10 min-w-0 flex-1 resize-none rounded-2xl border border-line bg-inset px-3 py-2.5 text-[13px] leading-5 placeholder:text-ink-3 read-only:text-ink-2"
      />
      <MicButton voice={voice} />
      <button
        type="submit"
        disabled={!draft.trim() || pending || busy}
        aria-label={t('agent.send')}
        title={t('agent.send')}
        className="grid size-10 shrink-0 place-items-center rounded-full bg-primary text-white transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-primary/40"
      >
        <SendHorizontal aria-hidden className="size-4" />
      </button>
    </form>
  )
}

function MicButton({ voice }: { voice: VoiceControls }) {
  const { t } = useI18n()
  const base = 'relative grid size-10 shrink-0 place-items-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50'

  if (voice.mode === 'setup') {
    return (
      <button type="button" onClick={voice.setup} disabled={voice.settingUp} aria-label={t('agent.voice.setup')} title={t('agent.voice.setupHint')} className={clsx(base, 'border-line bg-surface text-ink-2 hover:bg-inset hover:text-ink')}>
        {voice.settingUp ? (
          <Loader2 aria-hidden className="size-4 animate-spin" />
        ) : (
          <>
            <Mic aria-hidden className="size-4" />
            <span aria-hidden className="absolute -right-0.5 -bottom-0.5 grid size-4 place-items-center rounded-full bg-amber text-white ring-2 ring-surface">
              <Download className="size-2.5" />
            </span>
          </>
        )}
      </button>
    )
  }

  const listening = voice.state === 'listening'
  const unavailable = !voice.mode || voice.mode === 'none'
  const hint = voice.mode === 'none' ? t('agent.voice.none') : voice.mode === 'server' ? t('agent.voice.serverHint') : t('agent.voice.deviceHint')
  return (
    <button
      type="button"
      onClick={listening ? voice.stop : voice.start}
      disabled={unavailable || voice.state === 'working'}
      aria-pressed={listening}
      aria-label={listening ? t('agent.voice.stop') : t('agent.voice.start')}
      title={listening ? t('agent.voice.stop') : hint}
      className={clsx(base, listening ? 'border-danger bg-danger text-white' : 'border-line bg-surface text-ink-2 hover:bg-inset hover:text-ink')}
    >
      {listening && <span aria-hidden className="absolute inset-0 rounded-full bg-danger/30" style={{ transform: `scale(${1.12 + voice.level * 0.6})`, transition: 'transform 90ms linear' }} />}
      {voice.state === 'working' ? (
        <Loader2 aria-hidden className="size-4 animate-spin" />
      ) : listening ? (
        <Square aria-hidden className="relative size-3.5 fill-current" />
      ) : (
        <Mic aria-hidden className="size-4" />
      )}
    </button>
  )
}
