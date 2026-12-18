/**
 * Code 39 barcode as SVG, drawn here so labels print without any outside service.
 * Each character is 9 elements (bar, space, bar…), n = narrow, w = wide; '*' starts and ends.
 */
const CODE39: Record<string, string> = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw', B: 'nnwnnwnnw', C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn',
  F: 'nnwnwwnnn', G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn',
  K: 'wnnnnnnww', L: 'nnwnnnnww', M: 'wnwnnnnwn', N: 'nnnnwnnww', O: 'wnnnwnnwn',
  P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn', S: 'nnwnnnwwn', T: 'nnnnwnwwn',
  U: 'wwnnnnnnw', V: 'nwwnnnnnw', W: 'wwwnnnnnn', X: 'nwnnwnnnw', Y: 'wwnnwnnnn',
  Z: 'nwwnwnnnn', '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '*': 'nwnnwnwnn',
}

const NARROW = 1
const WIDE = 2.5

export function Barcode({ value, height = 40, className }: { value: string; height?: number; className?: string }) {
  const text = `*${value.toUpperCase().replace(/[^0-9A-Z. -]/g, '-')}*`
  const bars: Array<{ x: number; w: number }> = []
  let x = 0
  for (const ch of text) {
    const pattern = CODE39[ch]
    for (let i = 0; i < 9; i++) {
      const w = pattern[i] === 'w' ? WIDE : NARROW
      if (i % 2 === 0) bars.push({ x, w })
      x += w
    }
    x += NARROW
  }
  return (
    <svg role="img" aria-label={value} viewBox={`0 0 ${x} ${height}`} preserveAspectRatio="none" className={className} style={{ height }}>
      {bars.map((b, i) => <rect key={i} x={b.x} y={0} width={b.w} height={height} fill="#000" />)}
    </svg>
  )
}
