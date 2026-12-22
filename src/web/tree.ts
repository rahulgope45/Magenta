import type { Doc } from './generated/Doc.ts'
import type { Node } from './generated/Node.ts'
import type { Tokens } from './token.ts'

/** A node with the nodes inside it. The same object for as long as nothing in it changes. */
export type Branch = { node: Node; children: Branch[]; text: string }
export type Tree = { roots: Branch[]; tokens: Tokens; branches: Map<string, Branch> }

const keep = (next: Branch[], old: Branch[] | undefined) =>
  old && old.length === next.length && old.every((branch, i) => branch === next[i]) ? old : next

/**
 * Turns a document into a tree, and keeps every part of the old tree that did not change.
 * React skips what is the same object, so only what changed is drawn again.
 */
export function grow(doc: Doc, old?: Tree): Tree {
  const branches = new Map<string, Branch>()
  const branch = (id: string): Branch => {
    const node = doc.nodes[id]!, before = old?.branches.get(id), text = JSON.stringify(node)
    const children = keep('children' in node ? node.children.map(branch) : [], before?.children)
    const now = before && before.text === text && before.children === children ? before : { node, children, text }
    branches.set(id, now)
    return now
  }
  const roots = keep(doc.roots.map(branch), old?.roots)
  const tokens = old && JSON.stringify(old.tokens) === JSON.stringify(doc.tokens) ? old.tokens : doc.tokens
  return { roots, tokens, branches }
}
