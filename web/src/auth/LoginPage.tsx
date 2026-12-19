import { LoaderCircle, ShieldCheck } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { ApiError } from '@/api/client'
import { errorMessage } from '@/api/errorMessage'
import { anyLive } from '@/api/live'
import logo from '@/assets/bizpata-logo.png'
import { Button } from '@/components/Button'
import { LanguageSwitch } from '@/components/LanguageSwitch'
import { useI18n } from '@/i18n/context'
import { useAuth } from './context'

const USING_MOCKS = import.meta.env.VITE_USE_MOCKS === 'true'

/** Demo people, one per kind of view; the demo server knows them by login. */
const DEMO_PEOPLE = [
  ['tariqul', 'login.demo.md'],
  ['officer', 'login.demo.officer'],
  ['nasrin', 'login.demo.callHead'],
  ['mahmuda', 'login.demo.accounts'],
  ['selina', 'login.demo.hr'],
  ['rubina', 'login.demo.qc'],
  ['karim', 'login.demo.store'],
] as const

/** Staff log in with login and password (FR-PLT-01) and see that activity is recorded (FR-PLT-12). */
export function LoginPage() {
  const i18n = useI18n()
  const { t } = i18n
  const { state, login } = useAuth()
  const navigate = useNavigate()
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/dashboard'

  const [loginId, setLoginId] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (state.status === 'signedIn') return <Navigate to={from} replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await login(loginId.trim(), password)
      navigate(from, { replace: true })
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? t('error.loginFailed') : errorMessage(err, i18n))
    } finally {
      setBusy(false)
    }
  }

  const field =
    'mt-1 h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm focus:border-brand focus:outline-none'

  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="w-full max-w-sm">
        <div className="mb-3 flex justify-end">
          <LanguageSwitch />
        </div>
        <form onSubmit={submit} className="card p-6" noValidate>
          <img src={logo} alt="বীজপাতা: কৃষকের আস্থা" className="mx-auto h-16 w-auto" />
          <h1 className="mt-4 text-center font-display text-lg font-bold">{t('login.title')}</h1>

          <label className="mt-5 block text-xs font-medium text-ink-2">
            {t('login.login')}
            <input
              className={field}
              value={loginId}
              onChange={(e) => setLoginId(e.target.value)}
              autoComplete="username"
              autoFocus
              required
            />
          </label>
          <label className="mt-3 block text-xs font-medium text-ink-2">
            {t('login.password')}
            <input
              className={field}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </label>

          {error && (
            <p role="alert" className="mt-3 text-sm text-danger">
              {error}
            </p>
          )}

          <Button type="submit" className="mt-5 h-10! w-full" disabled={busy || !loginId.trim() || !password}>
            {busy && <LoaderCircle aria-hidden className="size-4 animate-spin" />}
            {t(busy ? 'login.submitting' : 'login.submit')}
          </Button>

          <p className="mt-4 flex items-start gap-2 rounded-xl bg-inset p-3 text-xs text-ink-2">
            <ShieldCheck aria-hidden className="mt-px size-4 shrink-0 text-primary" />
            {t('login.notice')}
          </p>
          {USING_MOCKS && (
            <div className="mt-3 text-center text-[11px] text-ink-3">
              {/* Sign-in goes to the real backend in the hybrid demo, where only the password "demo" works. */}
              <p>{t(anyLive() ? 'login.demoLive' : 'login.demo')}</p>
              <div className="mt-2 flex flex-wrap justify-center gap-1.5">
                {DEMO_PEOPLE.map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={loginId === id}
                    onClick={() => {
                      setLoginId(id)
                      setPassword('demo')
                      setError(null)
                    }}
                    className="rounded-full border border-line bg-surface px-2.5 py-1 text-ink-2 hover:border-brand hover:text-ink aria-pressed:border-brand aria-pressed:bg-brand-soft aria-pressed:text-ink"
                  >
                    {t(label)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </form>
      </div>
    </main>
  )
}
