/** Hue in degrees, the rest from 0 to 1. Not rounded, so that a slider goes on where it was. */
export type Hsva = { h: number; s: number; v: number; a: number }
export type Channel = 'r' | 'g' | 'b' | 'a'

/** What the picker starts with when there is no color. Not a gray, where the hue slider would do nothing. */
const NO_COLOR: Hsva = { h: 0, s: 1, v: 1, a: 1 }

const hex = (parts: number[]) => `#${parts.map((part) => part.toString(16).padStart(2, '0')).join('')}`.toUpperCase()

const COLOR = /^#([0-9a-f]{6}|[0-9a-f]{8})$/i

/** #RRGGBB or #RRGGBBAA. A gray has no hue and black no saturation, and then those of `before` stay. So does all of it for anything else, which is drawn before Rust can refuse it. */
export function read(color: string, before: Hsva = NO_COLOR): Hsva {
  if (!color) return NO_COLOR
  if (!COLOR.test(color)) return before
  const [r = 0, g = 0, b = 0, a = 1] = color.slice(1).match(/../g)!.map((part) => parseInt(part, 16) / 255)
  const v = Math.max(r, g, b), range = v - Math.min(r, g, b)
  if (!v) return { ...before, v, a }
  if (!range) return { ...before, s: 0, v, a }
  const sixth = v === r ? (g - b) / range : v === g ? 2 + (b - r) / range : 4 + (r - g) / range
  return { h: (sixth * 60 + 360) % 360, s: range / v, v, a }
}

/** Red, green and blue from 0 to 255, and the transparency in percent. */
export function channels({ h, s, v, a }: Hsva): Record<Channel, number> {
  const part = (n: number) => { const k = (n + h / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))) }
  return { r: part(5), g: part(3), b: part(1), a: Math.round(a * 100) }
}

/** As the format spells it. */
export function write(color: Hsva): string {
  const { r, g, b } = channels(color), a = Math.round(color.a * 255)
  return hex([r, g, b, ...(a < 255 ? [a] : [])])
}

/** The color with one of its numbers changed, or null when that is not a number. */
export function pick(color: Hsva, channel: Channel, value: unknown): Hsva | null {
  if (typeof value !== 'number' || Number.isNaN(value)) return null
  if (channel === 'a') return { ...color, a: Math.min(1, Math.max(0, value / 100)) }
  const { r, g, b }: Record<Channel, number> = { ...channels(color), [channel]: Math.min(255, Math.max(0, Math.round(value))) }
  return { ...read(hex([r, g, b]), color), a: color.a }
}
