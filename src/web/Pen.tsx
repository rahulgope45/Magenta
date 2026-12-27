import type { Fail } from './Editor.tsx'
import type { Field } from './fields.ts'
import { looked, type Look, type Pen } from './pen.ts'
import { Row } from './Row.tsx'
import type { Styles, Tokens } from './token.ts'

const FIELDS: [keyof Look, Field][] = [['color', { kind: 'color', label: 'Color' }], ['size', { kind: 'number', label: 'Size' }]]
/** Nothing is drawn with it yet. */
const show = () => {}

/** The color and size of the pencil or brush, for the lines that are still to be drawn. */
export function PenLook({ pen, look, set, tokens, styles, fail }: { pen: Pen; look: Look; set: (pen: Pen, look: Look) => void; tokens: Tokens; styles: Styles; fail: Fail }) {
  const save = async (key: keyof Look, value: unknown) => {
    const next = looked(look, key, value, tokens)
    if (typeof next === 'string') { fail(next); return false }
    set(pen, next)
    return true
  }
  return (
    // Another form for the other one, so that a draft never ends up in the wrong one.
    <div key={pen}>
      <h2>{pen}</h2>
      {FIELDS.map(([key, field]) => <Row key={key} field={field} label={field.label} value={look[key]} tokens={tokens} styles={styles} save={(value) => save(key, value)} show={show} />)}
      <p>Drag to draw. Escape goes back to selecting.</p>
    </div>
  )
}
