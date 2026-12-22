import { z } from 'zod'
import { Doc, Id, Node, TokenValue } from './schema.ts'

// Every change, from a person or an agent, is a list of these.
export const Op = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.literal('create'),
    parent: Id.nullable().default(null).describe('A frame id, or null for the top level'),
    index: z.number().int().min(0).optional(),
    node: Node.describe('Leave children empty; create them next with this id as parent'),
  }),
  z.strictObject({
    op: z.literal('update'), id: Id,
    props: z.record(z.string(), z.unknown()).describe('Properties to change; null clears an optional one'),
  }),
  z.strictObject({ op: z.literal('move'), id: Id, parent: Id.nullable(), index: z.number().int().min(0).optional() }),
  z.strictObject({ op: z.literal('delete'), id: Id }),
  z.strictObject({
    op: z.literal('set_token'), name: z.string().regex(/^[\w-]+$/),
    value: TokenValue.nullable().describe('A hex color or a number; null deletes the token'),
  }),
])
export type Op = z.infer<typeof Op>
export const Ops = z.array(Op).min(1).max(500)

const FIXED = ['id', 'type', 'children']

function get(doc: Doc, id: string): Node {
  const node = Object.hasOwn(doc.nodes, id) ? doc.nodes[id] : undefined
  if (!node) throw new Error(`No node "${id}"`)
  return node
}

function childList(doc: Doc, parent: string | null): string[] {
  if (parent === null) return doc.roots
  const node = get(doc, parent)
  if (node.type !== 'frame') throw new Error(`"${parent}" is a ${node.type}; only frames have children`)
  return node.children
}

function detach(doc: Doc, id: string) {
  const lists = [doc.roots, ...Object.values(doc.nodes).flatMap((n) => (n.type === 'frame' ? [n.children] : []))]
  for (const list of lists) {
    const at = list.indexOf(id)
    if (at >= 0) list.splice(at, 1)
  }
}

export function subtree(doc: Doc, id: string): string[] {
  const node = get(doc, id)
  return [id, ...(node.type === 'frame' ? node.children.flatMap((c) => subtree(doc, c)) : [])]
}

function apply(doc: Doc, op: Op) {
  switch (op.op) {
    case 'create': {
      if (Object.hasOwn(doc.nodes, op.node.id)) throw new Error(`"${op.node.id}" already exists`)
      if (op.node.type === 'frame' && op.node.children.length) throw new Error('Create children separately, using parent')
      const list = childList(doc, op.parent)
      doc.nodes[op.node.id] = structuredClone(op.node)
      list.splice(op.index ?? list.length, 0, op.node.id)
      return
    }
    case 'update': {
      const fixed = Object.keys(op.props).find((k) => FIXED.includes(k))
      if (fixed) throw new Error(`"${fixed}" cannot be updated; use move, create or delete`)
      const next: Record<string, unknown> = { ...get(doc, op.id), ...op.props }
      for (const key in next) if (next[key] === null) delete next[key]
      doc.nodes[op.id] = Node.parse(next)
      return
    }
    case 'move': {
      if (op.parent !== null && subtree(doc, op.id).includes(op.parent)) throw new Error(`Cannot move "${op.id}" inside itself`)
      get(doc, op.id)
      const list = childList(doc, op.parent)
      detach(doc, op.id)
      list.splice(op.index ?? list.length, 0, op.id)
      return
    }
    case 'delete': {
      const ids = subtree(doc, op.id)
      detach(doc, op.id)
      for (const id of ids) delete doc.nodes[id]
      return
    }
    case 'set_token':
      if (op.value === null) delete doc.tokens[op.name]
      else doc.tokens[op.name] = op.value
  }
}

const COLOR_PROPS = new Set(['fill', 'stroke', 'color'])
const NUMBER_PROPS = new Set(['strokeWidth', 'radius', 'gap', 'padding', 'size'])

/** Every $token must exist and hold the kind of value its property needs. */
export function checkTokens(doc: Doc) {
  for (const node of Object.values(doc.nodes)) {
    for (const [key, value] of Object.entries(node)) {
      const want = COLOR_PROPS.has(key) ? 'string' : NUMBER_PROPS.has(key) ? 'number' : null
      if (!want || typeof value !== 'string' || !value.startsWith('$')) continue
      const token = Object.hasOwn(doc.tokens, value.slice(1)) ? doc.tokens[value.slice(1)] : undefined
      if (token === undefined) throw new Error(`${node.id}.${key} uses missing token ${value}`)
      if (typeof token !== want) throw new Error(`${node.id}.${key} needs a ${want === 'string' ? 'color' : 'number'}, but ${value} is not one`)
    }
  }
}

/** All or nothing: returns a new document, or throws and leaves the old one untouched. */
export function applyOps(doc: Doc, ops: Op[]): Doc {
  const next = structuredClone(doc)
  ops.forEach((op, i) => {
    try { apply(next, op) } catch (e) {
      throw new Error(`Operation ${i} (${op.op}): ${e instanceof z.ZodError ? z.prettifyError(e) : (e as Error).message}`)
    }
  })
  checkTokens(next)
  return next
}
