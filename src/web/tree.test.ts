import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Doc } from './generated/Doc.ts'
import { grow, type Tree } from './tree.ts'

const frame = (id: string, children: string[], props = {}) => ({ id, name: id, type: 'frame', children, ...props })
const make = (props: object = {}, tokens = { brand: '#D6006C' }) => ({
  version: 1, name: 'T', tokens, roots: ['a', 'b'],
  nodes: { a: frame('a', ['a1', 'a2']), a1: frame('a1', []), a2: frame('a2', [], props), b: frame('b', []) },
}) as unknown as Doc

const [a, b] = [0, 1]
const at = (tree: Tree, ...path: number[]) => path.reduce((branches, i, depth) => (depth ? branches[0]!.children : branches).slice(i, i + 1), tree.roots)[0]!

test('nests the nodes in their order', () => {
  const { roots } = grow(make())
  assert.deepEqual(roots.map((r) => [r.node.id, r.children.map((c) => c.node.id)]), [['a', ['a1', 'a2']], ['b', []]])
})
test('the same design again keeps every object, so nothing is drawn again', () => {
  const first = grow(make()), second = grow(make(), first)
  assert.equal(second.roots, first.roots)
  assert.equal(second.tokens, first.tokens)
})
test('a change renews only the node and the frames around it', () => {
  const first = grow(make()), second = grow(make({ gap: 8 }), first)
  assert.notEqual(at(second, a), at(first, a))
  assert.notEqual(at(second, a, 1), at(first, a, 1))
  assert.equal(at(second, a, 0), at(first, a, 0))
  assert.equal(at(second, b), at(first, b))
})
test('a token change renews the tokens and no nodes', () => {
  const first = grow(make()), second = grow(make({}, { brand: '#0055FF' }), first)
  assert.notEqual(second.tokens, first.tokens)
  assert.equal(second.roots, first.roots)
})
test('moving a node renews the frames it left and joined, not the node', () => {
  const doc = make(), first = grow(doc)
  const second = grow({ ...doc, nodes: { ...doc.nodes, a: frame('a', ['a2']), b: frame('b', ['a1']) } } as unknown as Doc, first)
  assert.equal(second.roots[1]!.children[0], first.roots[0]!.children[0])
  assert.equal(second.roots[0]!.children[0], first.roots[0]!.children[1])
})
test('refuses a design nested so deep that drawing it would freeze the window', () => {
  const nested = (levels: number) => {
    const ids = Array.from({ length: levels }, (_, i) => `n${i}`)
    return { version: 1, name: 'T', tokens: {}, roots: ['n0'], nodes: Object.fromEntries(ids.map((id, i) => [id, frame(id, ids.slice(i + 1, i + 2))])) } as unknown as Doc
  }
  assert.equal(grow(nested(500)).branches.size, 500)
  assert.throws(() => grow(nested(501)), /500/)
  assert.throws(() => grow(nested(50_000)), /500/)
})
