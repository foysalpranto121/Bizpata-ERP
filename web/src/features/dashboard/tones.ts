/** Tinted tile colours from the Figma design: background/border and icon circle. */
export type Tone = 'warm' | 'lilac' | 'teal'

const TONE: Record<Tone, { tile: string; circle: string }> = {
  warm: { tile: 'bg-warm border-warm-strong', circle: 'bg-warm-strong text-[#9a5b12]' },
  lilac: { tile: 'bg-lilac border-lilac-strong', circle: 'bg-lilac-strong text-[#5b45c4]' },
  teal: { tile: 'bg-teal border-teal-strong', circle: 'bg-teal-strong text-[#0f6b75]' },
}

export const toneTile = (tone: Tone) => TONE[tone].tile
export const toneCircle = (tone: Tone) => TONE[tone].circle
