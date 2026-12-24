import type { FrameNode } from './generated/FrameNode.ts'
import { resolve, type Tokens } from './token.ts'

/** The stroke and the shadows as one CSS box-shadow. The first is on top. A stroke with a gradient is not in it. */
export function boxShadow({ stroke, strokeWidth, shadows }: FrameNode, tokens: Tokens): string | undefined {
  // An inset shadow instead of a border, so a stroke never changes the layout.
  const lines = typeof stroke === 'string' ? [`inset 0 0 0 ${resolve(tokens, strokeWidth)}px ${resolve(tokens, stroke)}`] : []
  for (const s of shadows) lines.push(`${s.x}px ${s.y}px ${s.blur}px ${s.spread}px ${resolve(tokens, s.color)}`)
  return lines.length ? lines.join(', ') : undefined
}
