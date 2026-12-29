import type { FrameNode as SavedFrame } from './generated/FrameNode.ts'
import type { GroupNode as SavedGroup } from './generated/GroupNode.ts'
import type { LineNode as SavedLine } from './generated/LineNode.ts'
import type { Node as Saved } from './generated/Node.ts'
import type { ShapeNode as SavedShape } from './generated/ShapeNode.ts'
import type { TextNode as SavedText } from './generated/TextNode.ts'
import type { VectorNode as SavedVector } from './generated/VectorNode.ts'
import { resolve, type Tokens } from './token.ts'

/** The place and size of a node, which can be tokens in the design. */
export const PLACE = ['x', 'y', 'w', 'h'] as const

/** A node as it is drawn: where it is and how large are numbers, so that everything here can count with them. */
type Drawn<N> = N extends unknown ? { [K in keyof N]: K extends 'x' | 'y' ? number : K extends 'w' | 'h' ? Exclude<N[K], `$${string}`> : N[K] } : never
export type Node = Drawn<Saved>
export type FrameNode = Drawn<SavedFrame>
export type GroupNode = Drawn<SavedGroup>
export type LineNode = Drawn<SavedLine>
export type ShapeNode = Drawn<SavedShape>
export type TextNode = Drawn<SavedText>
export type VectorNode = Drawn<SavedVector>
export type { Saved }

const isToken = (value: unknown): value is string => typeof value === 'string' && value.startsWith('$')
type Some = Partial<Record<(typeof PLACE)[number], unknown>>

/** What is only typed can be a token that is not there, or a color. Rust refuses that. */
const numberOf = (tokens: Tokens, name: string) => { const held = resolve(tokens, name); return typeof held === 'number' ? held : 0 }

/** The node as it is drawn. The same object if it uses no tokens for its place and size. */
export function placed(tokens: Tokens, node: Saved): Node {
  const own = node as Some, used = PLACE.filter((key) => isToken(own[key]))
  return (used.length ? { ...node, ...Object.fromEntries(used.map((key) => [key, numberOf(tokens, own[key] as string)])) } : node) as Node
}

/** These properties without the numbers that a token of the node stands for already. For what is measured, and not for what the user chose. */
export function kept<P extends object>(tokens: Tokens, node: Saved, props: P): Partial<P> {
  const own = node as Some
  return Object.fromEntries(Object.entries(props).filter(([key, value]) => { const old = PLACE.some((one) => one === key) ? own[key as 'x'] : null; return !isToken(old) || resolve(tokens, old) !== value })) as Partial<P>
}

/** An empty frame that only lays grain over what is behind it. Clicks go through it, and nothing is put in it. */
export const isVeil = (node: Node | undefined): boolean =>
  node?.type === 'frame' && node.grain > 0 && !node.children.length && !node.fill && !node.stroke && !node.picture && !node.glass && !node.shadows.length
