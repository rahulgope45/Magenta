import { useRef, type ReactNode } from 'react'
import type { Fail, Save } from './Editor.tsx'
import { LETTERS, typed, type Field } from './fields.ts'
import type { TextStyle } from './generated/TextStyle.ts'
import { Row } from './Row.tsx'
import type { Styles, Tokens } from './token.ts'
import { isHistory, isUndo, undoTyping } from './typing.ts'

const NO_TOKENS: Tokens = {}, NO_STYLES: Styles = {}
/** Only a layer is drawn before it is saved. */
const show = () => {}

type AddProps = { what: string; names: object; add: (name: string, form: FormData) => Promise<boolean>; fail: Fail; children?: ReactNode }

/** A name, and what else a new one needs. */
function Add({ what, names, add, fail, children }: AddProps) {
  const first = useRef<HTMLInputElement>(null)
  /** The field whose typing was undone last, so that it can come back, also when the field is empty now. */
  const undone = useRef<EventTarget>(null)
  return (
    <form className="field" onKeyDown={(e) => {
      // Undoes the typing if there is any. Otherwise the last change, as everywhere else.
      if (!isUndo(e) || !(e.target instanceof HTMLInputElement)) return
      if (!e.target.value && !(e.shiftKey && undone.current === e.target)) return
      undoTyping(e)
      undone.current = e.target
    }} onInput={(e) => { if (!isHistory(e)) undone.current = null }} onSubmit={async (e) => {
      e.preventDefault()
      const form = e.currentTarget, data = new FormData(form), name = String(data.get('name')).trim()
      // Setting it would replace the old one without a word.
      if (Object.hasOwn(names, name)) return fail(`There is already a ${what} "${name}". Choose another name, or change that one.`)
      if (!(await add(name, data))) return
      // Saving takes a moment. What was typed since then is for the next one, and stays.
      const inputs = [...form.querySelectorAll('input')], old = inputs.filter((input) => input.value === data.get(input.name))
      old.forEach((input) => { input.value = '' })
      undone.current = null
      if (old.length === inputs.length) first.current?.focus()
    }}>
      <input ref={first} name="name" aria-label={`Name of the new ${what}`} placeholder="Name" spellCheck={false} />
      {children}
      <button>Add</button>
    </form>
  )
}

const Remove = ({ what, remove }: { what: string; remove: () => void }) => <button aria-label={`Delete ${what}`} title="Delete" onClick={remove}>×</button>

/** What the whole design shares. Every use of a token or text style follows a change here. */
export function Design({ tokens, styles, save, fail }: { tokens: Tokens; styles: Styles; save: Save; fail: Fail }) {
  // Whatever the token holds now, it can become a color or a number. An empty value is refused: null would delete the token.
  const setToken = (name: string, value: unknown) => save([{ op: 'set_token', name, value: (typed({ kind: 'measure', label: '' }, String(value ?? '')) ?? '') as string | number }])
  const setStyle = (name: string, style: Record<string, unknown> | null) => save([{ op: 'set_text_style', name, style }])
  return (
    <>
      <h2>Tokens</h2>
      {Object.entries(tokens).map(([name, value]) => (
        <Row key={name} field={{ kind: typeof value === 'number' ? 'number' : 'color', label: name }} label={`Token ${name}`} value={value}
          tokens={NO_TOKENS} styles={NO_STYLES} save={(next) => setToken(name, next)} show={show}>
          <Remove what={`token ${name}`} remove={() => void save([{ op: 'set_token', name, value: null }])} />
        </Row>
      ))}
      <Add what="token" names={tokens} fail={fail} add={(name, form) => setToken(name, form.get('value'))}>
        <input name="value" aria-label="Value of the new token" placeholder="Value" spellCheck={false} />
      </Add>
      <h2>Text styles</h2>
      {Object.entries(styles).map(([name, style]) => (
        <div key={name} role="group" aria-label={`Text style ${name}`}>
          <h3>{name}<Remove what={`text style ${name}`} remove={() => void setStyle(name, null)} /></h3>
          {(Object.entries(LETTERS) as [keyof TextStyle, Field][]).map(([key, field]) => (
            <Row key={key} field={field} label={`${name} ${field.label.toLowerCase()}`} value={style[key]} tokens={tokens} styles={styles}
              save={(next) => setStyle(name, { [key]: next })} show={show} />
          ))}
        </div>
      ))}
      <Add what="text style" names={styles} fail={fail} add={(name) => setStyle(name, {})} />
      <p>Select a layer to see its properties.</p>
    </>
  )
}
