import { paint, places, type Look, type Range } from './accents.ts'
import type { Change } from './Editor.tsx'
import { LETTERS, type Field } from './fields.ts'
import type { TextNode } from './generated/TextNode.ts'
import { Row } from './Row.tsx'
import { letters, type Styles, type Tokens } from './token.ts'
import type { Preview } from './tree.ts'

const LOOK: Record<keyof Look, Field> = { font: LETTERS.font, weight: LETTERS.weight, italic: LETTERS.italic, color: { kind: 'color', label: 'Color' } }

/** Letters that the user selected in a text, and what they were then. */
export type Mark = Range & { id: string; words: string }

type Props = { node: TextNode; mark: Mark | null; tokens: Tokens; styles: Styles; change: Change; setPreview: (preview: Preview | null) => void }

/** The words of a text that look different, and those the user has selected, which can. */
export function Accents({ node, mark, tokens, styles, change, setPreview }: Props) {
  const { id, text } = node, all = places(text, node.accents), usual = letters(styles, node)
  // Not when it is the whole text, which has fields of its own, or when the text has changed since.
  const marked = mark && mark.id === id && mark.words && mark.words !== text && text.slice(mark.start, mark.end) === mark.words ? mark : null
  const rest = all.filter(({ start, end }) => start !== marked?.start || end !== marked.end)
  const chosen = marked && { start: marked.start, end: marked.end, look: all.find(({ start, end }) => start <= marked.start && marked.end <= end)?.look ?? {} }
  return (
    <>
      {[...(chosen ? [chosen] : []), ...rest].map((range) => {
        const words = text.slice(range.start, range.end), look = range.look
        const put = (props: { [key in keyof Look]: unknown }) => ({ accents: paint(text, node.accents, range, props) })
        const plain = () => void change(id, put({ font: null, weight: null, italic: null, color: null }))
        return (
          // Made anew for other words, so that what is still typed in a field is never saved on them.
          <div key={`${range.start} ${words}`} role="group" aria-label={`Letters ${words}`}>
            <h3><span title={words}>“{words}”</span>{Object.keys(look).length > 0 && <button aria-label={`Make ${words} look like the rest`} title="Like the rest" onClick={plain}>×</button>}</h3>
            {(Object.entries(LOOK) as [keyof Look, Field][]).map(([key, field]) => (
              <Row key={key} field={field} label={`${words} ${field.label.toLowerCase()}`} value={look[key]} tokens={tokens} styles={styles}
                usual={key === 'color' ? undefined : usual[key]}
                save={(value) => change(id, put({ [key]: value }))} show={(value) => setPreview(value === null ? null : { id, props: put({ [key]: value }) })} />
            ))}
          </div>
        )
      })}
      {!chosen && <p className="tip">Select letters in the text to change only those.</p>}
    </>
  )
}
