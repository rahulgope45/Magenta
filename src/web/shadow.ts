import type { FrameNode } from './generated/FrameNode.ts'
import type { ShapeNode } from './generated/ShapeNode.ts'
import { resolve, type Tokens } from './token.ts'

/** Whether the stroke is a box of its own. A shadow has no gradient, and is under a picture. */
export const needsBox = (box: FrameNode | ShapeNode) => box.stroke !== undefined && (typeof box.stroke === 'object' || ('picture' in box && box.picture !== undefined))

/** The stroke and the shadows as one CSS box-shadow. The first is on top. A stroke that `needsBox` is not in it. */
export function boxShadow(frame: FrameNode | ShapeNode, tokens: Tokens): string | undefined {
  const { stroke, strokeWidth, shadows } = frame
  // An inset shadow instead of a border, so a stroke never changes the layout.
  const lines = typeof stroke === 'string' && !needsBox(frame) ? [`inset 0 0 0 ${resolve(tokens, strokeWidth)}px ${resolve(tokens, stroke)}`] : []
  for (const s of shadows) lines.push(`${s.x}px ${s.y}px ${s.blur}px ${s.spread}px ${resolve(tokens, s.color)}`)
  return lines.length ? lines.join(', ') : undefined
}
