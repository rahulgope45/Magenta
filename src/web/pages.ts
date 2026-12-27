import { dropIndex, type Box } from './drag.ts'
import type { Op } from './generated/Op.ts'

/** A page in the list. */
export type PageName = { id: string; name: string }

/** The id and the name of a new page: Page 2 after Page 1. */
export function newPage(pages: readonly PageName[], taken: { has: (id: string) => boolean }): PageName {
  let n = pages.length + 1
  while (taken.has(`page-${n}`) || pages.some(({ name }) => name === `Page ${n}`)) n++
  return { id: `page-${n}`, name: `Page ${n}` }
}

/** These operations with the page named, because the window can show another one by the time they are done. */
export const onPage = (ops: readonly Op[], page: string): Op[] => ops.map((op) => ((op.op === 'create' || op.op === 'move') && !op.parent ? { ...op, parent: page } : op))

/** The place of a page that is dragged to this height in the list, not counting itself, and where to show a line. Null where it is already. */
export function reordered(rows: readonly Box[], from: number, y: number): { index: number; line: number } | null {
  const others = rows.toSpliced(from, 1), index = dropIndex(others, { x: 0, y }, 'column')
  if (index === from) return null
  const before = others[index - 1]
  return { index, line: before ? before.y + before.h : others[0]!.y }
}
