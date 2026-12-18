import { useMutation, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import clsx from 'clsx'
import { Lock, Maximize2, Minimize2, Square, Volume2, VolumeX, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { ApiError } from '@/api/client'
import { agentApi } from '@/api/endpoints'
import { errorMessage } from '@/api/errorMessage'
import type { AgentReview } from '@/api/types'
import { useSession } from '@/auth/context'
import { Tabs } from '@/components/Tabs'
import { useI18n } from '@/i18n/context'
import type { MessageKey } from '@/i18n/messages'
import { AgentOrb } from './AgentOrb'
import { isPhone, type AgentTab, type OrbMood } from './areas'
import { ChatTab } from './ChatTab'
import { chatStore, turnId } from './chatStore'
import { DiagramTab } from './DiagramTab'
import { ReviewTab } from './ReviewTab'
import { installSpeechPack, useSpeechOut, useVoiceInput, useVoiceMode, type VoiceProblem } from './voice'

const SPEAK_KEY = 'bizpata.agent.speak'

const PROBLEM: Record<VoiceProblem, MessageKey> = {
  denied: 'agent.voice.denied',
  noMic: 'agent.voice.noMic',
  noSpeech: 'agent.voice.noSpeech',
  failed: 'agent.voice.failed',
}

interface AgentPanelProps {
  review: UseQueryResult<AgentReview>
  tab: AgentTab
  onTab: (tab: AgentTab) => void
  wide: boolean
  onWide: (wide: boolean) => void
  side: 'left' | 'right'
  onClose: () => void
}

/**
 * The agent's panel: the review, the flow diagram and the chat, with voice. It floats over
 * whatever screen is open, so the MD can keep asking while looking at the records, and fills
 * the screen on a phone. Nothing here can change a record (FR-INS-04).
 */
export function AgentPanel({ review, tab, onTab, wide, onWide, side, onClose }: AgentPanelProps) {
  const i18n = useI18n()
  const { t, lang } = i18n
  const { staff } = useSession()
  const owner = staff.id
  const { pathname } = useLocation()
  const queryClient = useQueryClient()
  const titleId = useId()
  const panel = useRef<HTMLElement>(null)
  const [draft, setDraft] = useState('')
  const [note, setNote] = useState<string | null>(null)
  const [settingUp, setSettingUp] = useState(false)
  const [speakAll, setSpeakAll] = useState(() => localStorage.getItem(SPEAK_KEY) === '1')
  const speech = useSpeechOut()
  const asking = useMutation({ mutationFn: agentApi.ask })
  const voiceMode = useVoiceMode(lang)

  const ask = async (raw: string, byVoice = false) => {
    const text = raw.trim().slice(0, 500)
    if (!text || asking.isPending) return
    onTab('chat')
    setDraft('')
    setNote(null)
    chatStore.add(owner, { id: turnId(), who: 'me', text, byVoice })
    try {
      const reply = await asking.mutateAsync({ text, page: pathname })
      chatStore.add(owner, { id: turnId(), who: 'agent', text: reply.text, reply, lang })
      if (byVoice || speakAll) speech.speak(reply.text, lang)
    } catch (error) {
      chatStore.add(owner, { id: turnId(), who: 'agent', text: errorMessage(error, i18n), failed: { question: text, aiOff: error instanceof ApiError && error.code === 'AI_OFF' } })
    }
  }

  const voice = useVoiceInput({
    lang,
    mode: voiceMode.data,
    onInterim: setDraft,
    onText: (text) => void ask(text, true),
    onProblem: (problem, error) => setNote(error ? errorMessage(error, i18n) : t(PROBLEM[problem])),
  })

  const listen = () => {
    speech.stop()
    setNote(null)
    void voice.start()
  }

  const setup = async () => {
    setSettingUp(true)
    setNote(t('agent.voice.downloading'))
    const installed = await installSpeechPack(lang)
    setSettingUp(false)
    setNote(installed ? t('agent.voice.installed') : t('agent.voice.setupFailed'))
    await queryClient.invalidateQueries({ queryKey: ['agent', 'voice', lang] })
  }

  const canSpeak = speech.canSpeak(lang)
  const toggleSpeak = () => {
    if (!canSpeak) {
      setNote(t('agent.noVoice'))
      return
    }
    const next = !speakAll
    localStorage.setItem(SPEAK_KEY, next ? '1' : '0')
    setSpeakAll(next)
    if (!next) speech.stop()
  }

  // Focus moves into the panel when it opens, unless the chat box already took it.
  useEffect(() => {
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus()
  }, [])

  // Escape stops listening, then speaking, then closes.
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Escape') return
    e.stopPropagation()
    if (voice.state === 'listening') voice.cancel()
    else if (speech.speaking) speech.stop()
    else onClose()
  }

  // On a phone the panel covers the screen, so following a link closes it.
  const followed = () => {
    if (isPhone()) onClose()
  }

  const thinking = asking.isPending || voice.state === 'working'
  const mood: OrbMood = voice.state === 'listening' ? 'listening' : thinking ? 'thinking' : speech.speaking ? 'speaking' : 'idle'
  const status =
    voice.state === 'listening'
      ? t('agent.state.listening')
      : voice.state === 'working'
        ? t('agent.state.hearing')
        : asking.isPending
          ? t('agent.state.thinking')
          : speech.speaking
            ? t('agent.state.speaking')
            : t('agent.state.ready')
  const urgent = review.data?.todo.filter((x) => x.tone === 'act').length ?? 0

  return (
    <section
      ref={panel}
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className={clsx(
        'agent-pop fixed z-30 flex flex-col overflow-hidden bg-surface outline-none print:hidden',
        'max-sm:inset-0',
        'sm:bottom-4 sm:h-[min(780px,calc(100dvh-2rem))] sm:rounded-[20px] sm:border sm:border-line sm:shadow-[0_24px_64px_rgba(24,24,27,0.24)]',
        side === 'right' ? 'sm:right-4' : 'sm:left-4',
        wide ? 'sm:w-[min(1000px,calc(100vw-2rem))]' : 'sm:w-[440px]',
      )}
    >
      <header className="flex items-center gap-3 border-b border-line bg-gradient-to-r from-brand-soft to-surface px-4 py-3">
        <AgentOrb mood={mood} level={voice.level} size={44} />
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="font-display text-base leading-tight font-bold">
            {t('agent.name')}
          </h2>
          <p className="truncate text-xs text-ink-2" aria-live="polite">
            {status}
          </p>
        </div>
        {speech.speaking ? (
          <IconButton label={t('agent.stopReading')} onClick={speech.stop}>
            <Square aria-hidden className="size-3.5 fill-current" />
          </IconButton>
        ) : (
          <IconButton label={!canSpeak ? t('agent.noVoice') : speakAll ? t('agent.speakOff') : t('agent.speakOn')} pressed={canSpeak && speakAll} dim={!canSpeak} onClick={toggleSpeak}>
            {canSpeak && speakAll ? <Volume2 aria-hidden className="size-4" /> : <VolumeX aria-hidden className="size-4" />}
          </IconButton>
        )}
        <IconButton label={wide ? t('agent.narrower') : t('agent.wider')} onClick={() => onWide(!wide)} className="max-sm:hidden">
          {wide ? <Minimize2 aria-hidden className="size-4" /> : <Maximize2 aria-hidden className="size-4" />}
        </IconButton>
        <IconButton label={t('common.close')} onClick={onClose}>
          <X aria-hidden className="size-4" />
        </IconButton>
      </header>

      <Tabs
        label={t('agent.tabs')}
        tabs={[
          { id: 'review', label: t('agent.tab.review'), badge: urgent ? i18n.fmt.number(urgent) : undefined },
          { id: 'diagram', label: t('agent.tab.diagram') },
          { id: 'chat', label: t('agent.tab.chat') },
        ]}
        value={tab}
        onChange={onTab}
        className="flex min-h-0 flex-1 flex-col pt-1 [&>[role=tablist]]:px-3"
        panelClassName={tab === 'chat' ? 'flex min-h-0 flex-1 flex-col' : 'min-h-0 flex-1 overflow-y-auto overscroll-contain'}
      >
        {tab === 'review' ? (
          <ReviewTab review={review} wide={wide} onAsk={(q) => void ask(q)} onFollow={followed} />
        ) : tab === 'diagram' ? (
          <DiagramTab review={review} wide={wide} onWide={() => onWide(true)} onAsk={(q) => void ask(q)} onFollow={followed} />
        ) : (
          <ChatTab
            owner={owner}
            review={review}
            pending={asking.isPending}
            draft={draft}
            onDraft={setDraft}
            onAsk={(q) => void ask(q)}
            onFollow={followed}
            note={note}
            voice={{ mode: voiceMode.data, state: voice.state, level: voice.level, settingUp, start: listen, stop: voice.stop, setup: () => void setup() }}
            speech={speech}
          />
        )}
      </Tabs>

      <footer className="flex items-center gap-1.5 border-t border-line bg-inset px-4 py-2 text-[11px] leading-snug text-ink-3">
        <Lock aria-hidden className="size-3 shrink-0" />
        {t('agent.readOnly')}
      </footer>
    </section>
  )
}

interface IconButtonProps {
  label: string
  onClick: () => void
  pressed?: boolean
  /** Looks unavailable but still answers a click with a reason. */
  dim?: boolean
  className?: string
  children: ReactNode
}

function IconButton({ label, onClick, pressed, dim, className, children }: IconButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      aria-disabled={dim || undefined}
      className={clsx('grid size-9 shrink-0 place-items-center rounded-full text-ink-2 transition-colors hover:bg-surface hover:text-ink', dim && 'opacity-50', className)}
    >
      {children}
    </button>
  )
}
