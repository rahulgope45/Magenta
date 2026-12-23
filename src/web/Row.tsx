import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react'
import { fitting, SHADOW, typed, type Field } from './fields.ts'
import type { Shadow } from './generated/Shadow.ts'
import { resolve, type Styles, type Tokens } from './token.ts'
import { isHistory, isUndo, undoTyping } from './typing.ts'

type Save = (value: unknown) => Promise<boolean>
type Control = {
  field: Field
  label: string
  value: unknown
  tokens: Tokens
  styles: Styles
  save: Save
  /** Draws a value without saving it, or the saved one again for null. */
  show: (value: unknown) => void
}

const NEW_SHADOW: Shadow = { x: 0, y: 4, blur: 16, spread: 0, color: '#00000033' }

/** A field to type in. What is typed stays here until Enter or leaving the field, and longer if it is refused. */
function Typed({ field, label, value, save }: Control) {
  const saved = value === undefined ? '' : String(value)
  const [draft, setDraft] = useState<string | null>(null)
  /** The saved value at the time the draft was refused. */
  const [refused, setRefused] = useState<string | null>(null)
  const sent = useRef<string | null>(null)
  /** The saved value when the typing began, and whether all typing since then was undone. Then the saved value counts, whatever it is by now. */
  const start = useRef(saved), [undone, setUndone] = useState(false)
  const forget = () => { setDraft(null); setUndone(false); setRefused(null); sent.current = null }
  // Put right in another way, such as with a token. What was refused is of no use any more.
  useEffect(() => { if (refused !== null && refused !== saved) forget() }, [refused, saved])
  const keep = async () => {
    if (draft === null) return
    if (undone || draft === saved) return forget()
    sent.current = draft
    setRefused(null)
    const worked = await save(typed(field, draft))
    // Unless the user went on typing meanwhile.
    if (sent.current !== draft) return
    if (worked) forget()
    else setRefused(saved)
  }
  const props = {
    'aria-label': label, 'aria-invalid': refused !== null, spellCheck: false, value: undone ? saved : draft ?? saved,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (draft === null || undone) start.current = saved
      setDraft(e.currentTarget.value)
      setUndone(isHistory(e) && e.currentTarget.value === start.current)
      setRefused(null)
      sent.current = null
    },
    // What Enter has just sent, or what was refused, is not sent again.
    onBlur: () => { if (sent.current !== draft) void keep() },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.nativeEvent.isComposing) return
      const command = e.ctrlKey || e.metaKey
      if (e.key === 'Escape') forget()
      else if (e.key === 'Enter' && (field.kind !== 'lines' || command)) { e.preventDefault(); void keep() }
      // Undoes the typing if there is any. Otherwise the last change, as everywhere else.
      else if (isUndo(e) && draft !== null && (e.shiftKey || !(undone || draft === saved))) undoTyping(e)
    },
  }
  return field.kind === 'lines' ? <textarea {...props} rows={3} /> : <input {...props} />
}

/** What the color window starts with when there is no color. Not black, because choosing the same color again changes nothing. */
const NO_COLOR = '#010101'

/** The color itself. Opens the system's color window, which knows nothing of transparency. */
function Swatch({ label, value, tokens, save, show }: Control) {
  const input = useRef<HTMLInputElement>(null), color = String(resolve(tokens, value as string | undefined) ?? '')
  const start = color.slice(0, 7).toLowerCase() || NO_COLOR
  const now = useRef({ color, start, save, show })
  /** What the color window started with, while it is open and something was chosen. */
  const from = useRef<string | null>(null)
  useEffect(() => {
    now.current = { color, start, save, show }
    // Not while it is open, because that would also move the choice in the color window.
    if (from.current === null) input.current!.value = start
  })
  useEffect(() => {
    const el = input.current!, chosen = () => el.value.toUpperCase() + now.current.color.slice(7)
    const stop = () => {
      from.current = null
      removeEventListener('focus', done)
      removeEventListener('pointermove', done)
    }
    // Nothing says that the color window has closed, but until then this window cannot be used.
    const done = () => {
      const same = el.value === from.current
      stop()
      if (same) now.current.show(null)
      else void now.current.save(chosen())
    }
    // Comes for every step in the color window, so it only shows the color. Cancel chooses the first one again.
    const change = () => {
      if (from.current === null) {
        from.current = now.current.start
        addEventListener('focus', done)
        addEventListener('pointermove', done)
      }
      now.current.show(chosen())
    }
    el.addEventListener('change', change)
    return () => {
      el.removeEventListener('change', change)
      if (from.current === null) return
      stop()
      now.current.show(null)
    }
  }, [])
  return <input ref={input} type="color" aria-label={`${label}: choose a color`} data-empty={!color || undefined} />
}

/** A short list next to a field: its tokens, or hug and fill. */
function Choices({ field, label, value, tokens, save }: Control) {
  const fit = fitting(field, tokens), size = field.kind === 'size'
  if (!size && !fit.length) return null
  const chosen = typeof value === 'string' && (size || value.startsWith('$')) ? value : ''
  return (
    <select className="more" aria-label={size ? `${label}: hug or fill` : `${label}: token`} title={size ? 'Hug or fill' : 'Tokens'} value={chosen}
      onChange={(e) => void save(e.currentTarget.value || resolve(tokens, chosen))}>
      {(!size || !chosen) && <option value="">{size ? 'Fixed' : 'No token'}</option>}
      {size ? ['hug', 'fill'].map((word) => <option key={word}>{word}</option>)
        : fit.map(([name, held]) => <option key={name} value={name}>{`${name}  ${held}`}</option>)}
    </select>
  )
}

function Shadows({ value, tokens, styles, save, show }: Control) {
  const shadows = value as Shadow[]
  // The list is saved as a whole, and has no nulls for what goes back to the default.
  const put = (i: number, key: keyof Shadow, next: unknown) => shadows.map((old, other) => (other === i ? { ...old, [key]: next ?? (key === 'color' ? '' : 0) } : old))
  return (
    <>
      {shadows.map((shadow, i) => (
        <div key={i} role="group" aria-label={`Shadow ${i + 1}`}>
          <h3>Shadow {i + 1}<button aria-label={`Remove shadow ${i + 1}`} title="Remove" onClick={() => void save(shadows.filter((_, other) => other !== i))}>×</button></h3>
          {(Object.entries(SHADOW) as [keyof Shadow, Field][]).map(([key, field]) => (
            <Row key={key} field={field} label={`Shadow ${i + 1} ${field.label.toLowerCase()}`} value={shadow[key]} tokens={tokens} styles={styles}
              save={(next) => save(put(i, key, next))} show={(next) => show(next === null ? null : put(i, key, next))} />
          ))}
        </div>
      ))}
      <button className="add" onClick={() => void save([...shadows, NEW_SHADOW])}>Add a shadow</button>
    </>
  )
}

/** One property: its name, what it is edited with, and `children` after that. */
export function Row({ children, ...control }: Control & { children?: ReactNode }) {
  const { field, label, value, save } = control
  if (field.kind === 'shadows') return <Shadows {...control} />
  return (
    <div className="field">
      <span aria-hidden="true" title={field.label}>{field.label}</span>
      {field.kind === 'switch' ? <input type="checkbox" aria-label={label} checked={value === true} onChange={(e) => void save(e.currentTarget.checked)} />
        : field.kind === 'choice' ? (
          <select aria-label={label} value={String(value)} onChange={(e) => void save(e.currentTarget.value)}>
            {field.options.map((word) => <option key={word}>{word}</option>)}
          </select>
        )
        : field.kind === 'style' ? (
          // Without one, a text keeps the look it had.
          <select aria-label={label} value={value === undefined ? '' : String(value)} onChange={(e) => void save(e.currentTarget.value || null)}>
            <option value="">No style</option>
            {Object.keys(control.styles).map((name) => <option key={name}>{name}</option>)}
          </select>
        )
        : field.kind === 'shown' ? <input aria-label={label} readOnly value={Array.isArray(value) ? value.join(' ') : String(value)} />
        : <>{field.kind === 'color' && <Swatch {...control} />}<Typed {...control} /><Choices {...control} /></>}
      {children}
    </div>
  )
}
