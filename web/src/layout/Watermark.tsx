import { useEffect, useState } from 'react'
import { useI18n } from '@/i18n/context'

const escapeXml = (text: string) =>
  text.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c] ?? c)

/**
 * A faint, repeating "officer name · time" across every screen (FR-PLT-12, NFR-SEC-06),
 * so a photo or screenshot of the screen shows who had it open and when.
 * It never blocks clicks and screen readers skip it.
 */
export function Watermark({ name }: { name: string }) {
  const { fmt } = useI18n()
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])

  const text = escapeXml(`${name} · ${fmt.dateTime(now)}`)
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='440' height='240'>` +
    `<text x='220' y='120' text-anchor='middle' transform='rotate(-24 220 120)' ` +
    `font-family='Inter Variable, Noto Sans Bengali Variable, sans-serif' font-size='13' fill='rgba(24,24,27,0.055)'>${text}</text></svg>`

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-40"
      style={{ backgroundImage: `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")` }}
    />
  )
}
