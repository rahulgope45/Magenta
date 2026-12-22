import { z } from 'zod'

// The one definition of a Magenta document. Objects are strict on purpose:
// an agent's misspelled property must fail loudly, never be ignored.

export const Id = z.string().regex(/^[\w-]{1,64}$/).describe('Letters, digits, _ and -')
const TokenRef = z.string().regex(/^\$[\w-]+$/).describe('Token reference such as $primary')
const Hex = z.string().regex(/^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/).describe('#RRGGBB or #RRGGBBAA')
const Color = z.union([Hex, TokenRef])
const Num = z.union([z.number().min(0), TokenRef])
const Size = z.union([z.number().min(0), z.literal('hug'), z.literal('fill')])

const base = {
  id: Id,
  name: z.string().min(1),
  x: z.number().default(0).describe('Used at top level or inside a frame with layout "none"'),
  y: z.number().default(0),
  w: Size.default('hug'),
  h: Size.default('hug'),
  opacity: z.number().min(0).max(1).default(1),
}
const box = { fill: Color.optional(), stroke: Color.optional(), strokeWidth: Num.default(1) }

export const FrameNode = z.strictObject({
  ...base, ...box,
  type: z.literal('frame'),
  radius: Num.default(0),
  layout: z.enum(['none', 'row', 'column']).default('none'),
  gap: Num.default(0),
  padding: Num.default(0),
  align: z.enum(['start', 'center', 'end', 'stretch']).default('start'),
  justify: z.enum(['start', 'center', 'end', 'between']).default('start'),
  clip: z.boolean().default(false),
  children: z.array(Id).default([]),
})
export const TextNode = z.strictObject({
  ...base,
  type: z.literal('text'),
  text: z.string(),
  color: Color.default('#1A1A1A'),
  font: z.string().regex(/^[\w -]+$/).default('Inter'),
  size: Num.default(16),
  weight: z.number().int().min(100).max(900).default(400),
  lineHeight: z.number().positive().default(1.4).describe('Multiple of the font size'),
  textAlign: z.enum(['left', 'center', 'right']).default('left'),
})
export const VectorNode = z.strictObject({
  ...base, ...box,
  type: z.literal('vector'),
  viewBox: z.tuple([z.number(), z.number(), z.number().positive(), z.number().positive()]),
  path: z.string().describe('SVG path data'),
  fillRule: z.enum(['nonzero', 'evenodd']).default('nonzero'),
})

export const Node = z.discriminatedUnion('type', [FrameNode, TextNode, VectorNode])
export type Node = z.infer<typeof Node>
export const TokenValue = z.union([Hex, z.number().min(0)])

export const Doc = z.strictObject({
  version: z.literal(1),
  name: z.string().min(1),
  tokens: z.record(z.string().regex(/^[\w-]+$/), TokenValue),
  roots: z.array(Id),
  nodes: z.record(Id, Node),
})
export type Doc = z.infer<typeof Doc>

export const emptyDoc = (name = 'Untitled'): Doc => ({ version: 1, name, tokens: {}, roots: [], nodes: {} })
