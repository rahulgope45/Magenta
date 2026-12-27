import { letters } from './token.ts'
import type { Branch, Tree } from './tree.ts'

/** What an SVG of this layer, or of everything, cannot keep. */
export function lost(tree: Tree, id: string | null): string[] {
  const fonts = new Set<string>()
  let glass = false
  const visit = ({ node, children }: Branch) => {
    if (!node.opacity && node.id !== id) return
    if (node.type === 'text') for (const { font } of [letters(tree.styles, node), ...node.accents]) if (font) fonts.add(font)
    if (node.type === 'frame' && node.glass) glass = true
    children.forEach(visit)
  }
  const branch = id === null ? null : tree.branches.get(id)
  ;(branch ? [branch] : tree.roots).forEach(visit)
  const all = [...fonts], last = all.pop()
  return [
    ...(last ? [`Texts need the ${all.length ? `fonts ${all.join(', ')} and ${last}` : `font ${last}`} on the computer that opens the file.`] : []),
    ...(glass ? ['Glass is exported without the blur behind it.'] : []),
  ]
}
