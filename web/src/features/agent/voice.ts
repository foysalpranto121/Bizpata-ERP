/**
 * Voice for the agent, kept on the company's own machines (SRS 2.4, NFR-SEC-03: nothing goes
 * to a cloud AI service). Speech becomes text either in the browser, told to stay on this
 * computer (processLocally), or on the office AI computer, which already turns call
 * recordings into text (FR-INS-07). The browser's cloud recognizer is never used. Answers are
 * read aloud only by voices installed on this computer; online voices are skipped.
 */
import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { agentApi } from '@/api/endpoints'
import type { Lang } from '@/i18n/format'

// ---------------------------------------------------------------- speech to text

/** The parts of the Web Speech API used here; TypeScript's DOM types do not have them yet. */
interface RecognitionResult {
  isFinal: boolean
  [index: number]: { transcript: string }
}
interface RecognitionEvent {
  results: { length: number; [index: number]: RecognitionResult }
}
interface Recognition {
  lang: string
  interimResults: boolean
  continuous: boolean
  maxAlternatives: number
  processLocally: boolean
  start(): void
  stop(): void
  abort(): void
  onresult: ((event: RecognitionEvent) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
}
type PackState = 'available' | 'downloadable' | 'downloading' | 'unavailable'
interface PackQuery {
  langs: string[]
  processLocally: boolean
}
interface RecognitionClass {
  new (): Recognition
  prototype: object
  available?: (query: PackQuery) => Promise<PackState>
  install?: (query: PackQuery) => Promise<boolean>
}

const SPEECH_LANG: Record<Lang, string> = { en: 'en-US', bn: 'bn-BD' }

/** A recognizer that can be told to stay on this computer, or none. */
function localRecognizer(): RecognitionClass | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass }
  const SR = w.SpeechRecognition ?? w.webkitSpeechRecognition
  return SR && 'processLocally' in SR.prototype && typeof SR.available === 'function' ? SR : null
}

const canRecord = () => typeof MediaRecorder !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function'

/**
 * device: the browser turns speech into text on this computer.
 * setup: it can, after fetching its speech pack once.
 * server: the recording goes to the office AI computer.
 * none: this browser can do neither.
 */
export type VoiceMode = 'device' | 'setup' | 'server' | 'none'

async function detectMode(lang: Lang): Promise<VoiceMode> {
  const SR = localRecognizer()
  if (SR?.available) {
    const state = await SR.available({ langs: [SPEECH_LANG[lang]], processLocally: true }).catch((): PackState => 'unavailable')
    if (state === 'available') return 'device'
    if (state === 'downloadable' || state === 'downloading') return 'setup'
  }
  return canRecord() ? 'server' : 'none'
}

export function useVoiceMode(lang: Lang) {
  return useQuery({ queryKey: ['agent', 'voice', lang], queryFn: () => detectMode(lang), staleTime: Infinity, retry: false })
}

/** Fetches the browser's speech pack for the language once; speech then stays on this computer. */
export async function installSpeechPack(lang: Lang): Promise<boolean> {
  const SR = localRecognizer()
  if (!SR?.install) return false
  return SR.install({ langs: [SPEECH_LANG[lang]], processLocally: true }).catch(() => false)
}

export type ListenState = 'idle' | 'listening' | 'working'
export type VoiceProblem = 'denied' | 'noMic' | 'noSpeech' | 'failed'

/** What the chat's microphone button needs from the panel. */
export interface VoiceControls {
  mode: VoiceMode | undefined
  state: ListenState
  level: number
  settingUp: boolean
  start: () => void
  stop: () => void
  setup: () => void
}

interface VoiceInputOptions {
  lang: Lang
  mode: VoiceMode | undefined
  /** The words heard so far (on this computer only). */
  onInterim: (text: string) => void
  /** The finished question. */
  onText: (text: string) => void
  /** `error` is the AI computer's answer when it refused. */
  onProblem: (problem: VoiceProblem, error?: unknown) => void
}

/** A question never runs longer than this. */
const MAX_SECONDS = 30

/** Listens once: start, speak, stop (or pause); the text arrives through onText. */
export function useVoiceInput(options: VoiceInputOptions) {
  const latest = useRef(options)
  useEffect(() => {
    latest.current = options
  })
  const [state, setState] = useState<ListenState>('idle')
  const [level, setLevel] = useState(0)
  const session = useRef<{ stop: () => void; cancel: () => void } | null>(null)

  const cancel = useCallback(() => {
    session.current?.cancel()
    session.current = null
    setState('idle')
    setLevel(0)
  }, [])
  // Closing the panel turns the microphone off.
  useEffect(() => cancel, [cancel])

  const start = useCallback(async () => {
    const { lang, mode } = latest.current
    if (session.current || (mode !== 'device' && mode !== 'server')) return
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    } catch (error) {
      latest.current.onProblem(error instanceof DOMException && error.name === 'NotAllowedError' ? 'denied' : 'noMic')
      return
    }

    // Loudness for the orb's glow.
    const audio = new AudioContext()
    const analyser = audio.createAnalyser()
    analyser.fftSize = 512
    audio.createMediaStreamSource(stream).connect(analyser)
    const samples = new Uint8Array(analyser.fftSize)
    let frame = 0
    let raf = 0
    const measure = () => {
      analyser.getByteTimeDomainData(samples)
      let sum = 0
      for (const sample of samples) sum += ((sample - 128) / 128) ** 2
      if (frame++ % 3 === 0) setLevel(Math.min(1, Math.sqrt(sum / samples.length) * 5))
      raf = requestAnimationFrame(measure)
    }
    raf = requestAnimationFrame(measure)

    let done = false
    let timer = 0
    const release = () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(timer)
      stream.getTracks().forEach((track) => track.stop())
      void audio.close()
      session.current = null
      setLevel(0)
    }
    timer = window.setTimeout(() => session.current?.stop(), MAX_SECONDS * 1000)

    const SR = mode === 'device' ? localRecognizer() : null
    if (SR) {
      const recognition = new SR()
      recognition.lang = SPEECH_LANG[lang]
      recognition.processLocally = true
      recognition.interimResults = true
      recognition.continuous = false
      recognition.maxAlternatives = 1
      let heard = ''
      recognition.onresult = (event) => {
        heard = ''
        for (let i = 0; i < event.results.length; i++) heard += event.results[i][0].transcript
        heard = heard.trim()
        latest.current.onInterim(heard)
      }
      recognition.onerror = (event) => {
        if (done || event.error === 'aborted') return
        done = true
        const problem: Record<string, VoiceProblem> = { 'not-allowed': 'denied', 'service-not-allowed': 'denied', 'no-speech': 'noSpeech', 'audio-capture': 'noMic' }
        latest.current.onProblem(problem[event.error] ?? 'failed')
      }
      recognition.onend = () => {
        release()
        setState('idle')
        if (done) return
        done = true
        if (heard) latest.current.onText(heard)
        else latest.current.onProblem('noSpeech')
      }
      session.current = {
        stop: () => recognition.stop(),
        cancel: () => {
          done = true
          recognition.abort()
          release()
        },
      }
      recognition.start()
      setState('listening')
      return
    }

    // Record, then the office AI computer turns the recording into text.
    const type = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : ''
    const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
    const chunks: Blob[] = []
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data)
    }
    recorder.onstop = async () => {
      release()
      if (done) return
      done = true
      const speech = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' })
      if (!speech.size) {
        setState('idle')
        latest.current.onProblem('noSpeech')
        return
      }
      setState('working')
      try {
        const text = (await agentApi.listen(speech)).text.trim()
        setState('idle')
        if (text) latest.current.onText(text)
        else latest.current.onProblem('noSpeech')
      } catch (error) {
        setState('idle')
        latest.current.onProblem('failed', error)
      }
    }
    session.current = {
      stop: () => {
        if (recorder.state !== 'inactive') recorder.stop()
      },
      cancel: () => {
        done = true
        if (recorder.state !== 'inactive') recorder.stop()
        release()
      },
    }
    recorder.start()
    setState('listening')
  }, [])

  const stop = useCallback(() => session.current?.stop(), [])
  return { state, level, start, stop, cancel }
}

// ---------------------------------------------------------------- text to speech

const hasSynthesis = () => typeof speechSynthesis !== 'undefined'

/** Voices installed on this computer; an online voice would send the words away to be spoken. */
let localVoices: SpeechSynthesisVoice[] = []
const readVoices = () => {
  const next = hasSynthesis() ? speechSynthesis.getVoices().filter((voice) => voice.localService) : []
  const same = next.length === localVoices.length && next.every((voice, i) => voice.voiceURI === localVoices[i].voiceURI)
  if (!same) localVoices = next
}
const subscribeVoices = (listener: () => void) => {
  if (!hasSynthesis()) return () => {}
  const changed = () => {
    readVoices()
    listener()
  }
  speechSynthesis.addEventListener('voiceschanged', changed)
  readVoices()
  return () => speechSynthesis.removeEventListener('voiceschanged', changed)
}
const voicesNow = () => localVoices

/** Money and long numbers the way people say them: "BDT 3,81,117" becomes "381117 taka". */
export function forSpeech(text: string, lang: Lang): string {
  const spoken =
    lang === 'bn'
      ? text.replace(/৳\s?([০-৯,]+)/g, (_, n: string) => `${n} টাকা`).replace(/([০-৯]),(?=[০-৯])/g, '$1')
      : text.replace(/BDT\s?([\d,]+(?:\.\d+)?)/g, (_, n: string) => `${n} taka`).replace(/(\d),(?=\d)/g, '$1')
  return spoken.replace(/\s·\s/g, ', ')
}

export function useSpeechOut() {
  const voices = useSyncExternalStore(subscribeVoices, voicesNow, voicesNow)
  const [speaking, setSpeaking] = useState(false)
  const current = useRef<SpeechSynthesisUtterance | null>(null)

  const voiceFor = useCallback(
    (lang: Lang) => voices.find((voice) => voice.default && voice.lang.toLowerCase().startsWith(lang)) ?? voices.find((voice) => voice.lang.toLowerCase().startsWith(lang)),
    [voices],
  )

  const stop = useCallback(() => {
    current.current = null
    if (hasSynthesis()) speechSynthesis.cancel()
    setSpeaking(false)
  }, [])

  /** False when this computer has no voice for the language; nothing is spoken then. */
  const speak = useCallback(
    (text: string, lang: Lang) => {
      const voice = voiceFor(lang)
      if (!voice) return false
      speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(forSpeech(text, lang))
      utterance.voice = voice
      utterance.lang = voice.lang
      const finished = () => {
        if (current.current !== utterance) return
        current.current = null
        setSpeaking(false)
      }
      utterance.onstart = () => {
        if (current.current === utterance) setSpeaking(true)
      }
      utterance.onend = finished
      utterance.onerror = finished
      current.current = utterance
      speechSynthesis.speak(utterance)
      return true
    },
    [voiceFor],
  )

  useEffect(() => stop, [stop])
  return { canSpeak: (lang: Lang) => !!voiceFor(lang), speak, stop, speaking }
}
