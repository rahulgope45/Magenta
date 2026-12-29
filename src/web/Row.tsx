import { useEffect, useId, useRef, useState, type ChangeEvent, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import type { Writing } from './accents.ts'
import { ADJUST, fitting, FONTS, inShort, SHADOW, typed, type Field } from './fields.ts'
import type { Fill } from './generated/Fill.ts'
import type { Picture } from './generated/Picture.ts'
import type { Shadow } from './generated/Shadow.ts'
import { css } from './gradient.ts'
import { FillEditor, nameOf } from './Gradients.tsx'
import { Picker } from './Picker.tsx'
import { resolve, SIDES, sidesOf, type Styles, type Tokens } from './token.ts'
import { isHistory, isUndo, undoTyping } from './typing.ts'
import type { FrameNode } from './node.ts'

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
  /** Hears when a color or gradient is opened, and closed. */
  opened?: (open: boolean) => void
  /** How large the box is that a gradient is drawn in. */
  room?: (() => { w: number; h: number }) | undefined
  /** What it is when it has no value of its own. */
  usual?: string | number | boolean | undefined
  /** For the words of a text. */
  writing?: Writing | undefined
  /** For a photo: whether the user is drawing around a part of it, and what starts or stops that. */
  around?: { on: boolean; set: (on: boolean) => void } | undefined
}

const NEW_SHADOW: Shadow = { x: 0, y: 4, blur: 16, spread: 0, color: '#00000033' }

/** A field to type in. What is typed stays here until Enter or leaving the field, and longer if it is refused. */
export function Typed({ field, label, value, usual, writing, save }: Pick<Control, 'field' | 'label' | 'value' | 'usual' | 'writing' | 'save'>) {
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
    placeholder: usual === undefined ? undefined : String(usual),
    'aria-label': label, 'aria-invalid': refused !== null, spellCheck: false, value: undone ? saved : draft ?? saved,
    onFocus: () => writing?.fresh(),
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      writing?.typing(e.currentTarget.value, e.currentTarget.selectionEnd ?? 0, isHistory(e))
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
      if (e.key === 'Escape') { forget(); writing?.fresh() }
      else if (e.key === 'Enter' && (field.kind !== 'lines' || command)) { e.preventDefault(); void keep() }
      // Undoes the typing if there is any. Otherwise the last change, as everywhere else.
      else if (isUndo(e) && draft !== null && (e.shiftKey || !(undone || draft === saved))) undoTyping(e)
    },
  }
  return field.kind === 'lines' ? <textarea {...props} rows={3} onSelect={({ currentTarget: { value: text, selectionStart: start, selectionEnd: end } }) => writing?.mark(text, { start, end })} /> : <input {...props} />
}

/** What a size can be besides a number. */
const WORDS: { [kind in Field['kind']]?: string[] } = { size: ['hug', 'fill'], side: ['fill'], content: ['hug'] }

/** A short list next to a field: hug and fill, its tokens, or the fonts that come with the app. */
function Choices({ field, label, value, tokens, save }: Control) {
  if (field.kind === 'font') {
    const chosen = FONTS.find((font) => font === value) ?? ''
    return (
      <select className="more" aria-label={`${label}: included`} title="Fonts that come with Magenta" value={chosen} onChange={(e) => void save(e.currentTarget.value)}>
        {!chosen && <option value="" disabled>Another font</option>}
        {FONTS.map((font) => <option key={font}>{font}</option>)}
      </select>
    )
  }
  const fit = fitting(field, tokens), words = WORDS[field.kind] ?? [], size = words.length > 0
  if (!size && !fit.length) return null
  const chosen = typeof value === 'string' && (words.includes(value) || value.startsWith('$')) ? value : '', all = fit.length ? [...words, 'token'] : words
  return (
    <select className="more" aria-label={`${label}: ${all.join(' or ')}`} title={!size ? 'Tokens' : all.join(' or ').replace(/^./, (first) => first.toUpperCase())} value={chosen}
      onChange={(e) => void save(e.currentTarget.value || resolve(tokens, chosen))}>
      {!words.includes(chosen) && <option value="">{size ? 'Fixed' : 'No token'}</option>}
      {words.map((word) => <option key={word}>{word}</option>)}
      {fit.map(([name, held]) => <option key={name} value={name}>{`${name}  ${held}`}</option>)}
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

/** The photo, and what is changed about it. */
function PictureRows({ children, ...control }: Control & { children?: ReactNode }) {
  const { field, label, tokens, styles, save, show, around } = control, picture = control.value as Picture
  return (
    <>
      <div className="field">
        <span aria-hidden="true" title={field.label}>{field.label}</span>
        <input aria-label={label} readOnly title="Double-click it on the canvas to crop it" value={picture.file} />
        <button aria-label="Remove the picture" title="Remove" onClick={() => void save(null)}>×</button>
        {children}
      </div>
      {(Object.keys(ADJUST) as (keyof typeof ADJUST)[]).map((key) => {
        const adjust = ADJUST[key], put = (next: unknown) => ({ ...picture, [key]: next ?? adjust.usual })
        return <Row key={key} field={adjust} label={`${label} ${adjust.label.toLowerCase()}`} value={picture[key]} tokens={tokens} styles={styles} save={(next) => save(put(next))} show={(next) => show(next === null ? null : put(next))} />
      })}
      <div className="field">
        <span aria-hidden="true" title="In front">In front</span>
        <input aria-label={`${label}: in front`} readOnly title="The part of the photo that covers what is in the frame" value={picture.front ? 'a part of it' : 'nothing'} />
        {around && <button aria-label="Draw around the part in front" title="Draw around the part in front, such as a person" aria-pressed={around.on} onClick={(e) => { e.currentTarget.blur(); around.set(!around.on) }}>
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeDasharray="2 1.6" aria-hidden="true"><path d="M8 2.5c3 0 5.5 1.7 5.5 4.3S11 11.5 7.5 11.5 2.5 9.5 2.5 6.8 5 2.5 8 2.5z" /></svg>
        </button>}
        {picture.front && <button aria-label="Nothing in front" title="Remove" onClick={() => { const { front: _, ...rest } = picture; void save(rest) }}>×</button>}
      </div>
      {around?.on && <p>Drag on the photo, once around what should be in front. Escape stops.</p>}
    </>
  )
}

/** One field for all of it, such as `96 48`, and one for each side when that is open. */
function PaddingRows({ children, ...control }: Control & { children?: ReactNode }) {
  const { field, label, value, tokens, styles, save, show } = control, padding = value as FrameNode['padding'], sides = sidesOf(padding)
  const [open, setOpen] = useState(false), rows = useId()
  const plain = typeof padding === 'object' ? inShort(padding) : padding
  return (
    <>
      <div className="field">
        <span aria-hidden="true" title={field.label}>{field.label}</span>
        <Typed {...control} value={plain} />
        <Choices {...control} field={{ kind: 'measure', label: field.label }} value={plain} />
        <button aria-label={`${label}: each side`} title="Each side" aria-expanded={open} aria-controls={open ? rows : undefined} onClick={() => setOpen(!open)}>
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" aria-hidden="true"><path d="M5 2.5h6M5 13.5h6M2.5 5v6M13.5 5v6" /></svg>
        </button>
        {children}
      </div>
      {open && (
        <div id={rows} role="group" aria-label={`${label} of each side`} className="sides">
          {SIDES.map((side) => {
            const put = (next: unknown) => ({ ...sides, [side]: next ?? 0 }), name = side.replace(/^./, (first) => first.toUpperCase())
            return <Row key={side} field={{ kind: 'measure', label: name }} label={`${label} ${side}`} value={sides[side]} tokens={tokens} styles={styles} save={(next) => save(put(next))} show={(next) => show(next === null ? null : put(next))} />
          })}
        </div>
      )}
    </>
  )
}

/** One property: its name, what it is edited with, and `children` after that. */
export function Row({ children, open: first = false, ...control }: Control & { children?: ReactNode; open?: boolean }) {
  const { field, label, value, save, show, tokens } = control
  const [open, setOpen] = useState(first), picker = useId(), swatch = useRef<HTMLButtonElement>(null)
  if (field.kind === 'shadows') return <Shadows {...control} />
  if (field.kind === 'padding') return <PaddingRows {...control}>{children}</PaddingRows>
  if (field.kind === 'picture') return <PictureRows {...control}>{children}</PictureRows>
  // The color itself, also when the value is a token. Choosing another one replaces the token.
  const paint = field.kind === 'color' || field.kind === 'fill' ? String(css(tokens, value as Fill | undefined) ?? '') : null
  const gradient = paint !== null && typeof value === 'object'
  const row = (
    <div className="field">
      <span aria-hidden="true" title={field.label}>{field.label}</span>
      {field.kind === 'clip' ? (
        // A shape comes from an agent. Here it can only be taken away.
        <select aria-label={label} value={typeof value === 'object' ? 'shape' : String(value)} onChange={(e) => void save(e.currentTarget.value === 'true')}>
          <option value="false">no</option>
          <option value="true">to its box</option>
          {typeof value === 'object' && <option value="shape">to a shape</option>}
        </select>
      )
        : field.kind === 'free' ? (
          <select aria-label={label} title="Freely: X and Y place it in the frame, and the others close up" value={String(value)} onChange={(e) => void save(e.currentTarget.value === 'true')}>
            <option value="false">in the layout</option>
            <option value="true">freely</option>
          </select>
        )
        : field.kind === 'yes' ? (
          <select aria-label={label} value={String(value ?? '')} onChange={(e) => void save(e.currentTarget.value ? e.currentTarget.value === 'true' : null)}>
            {control.usual !== undefined && <option value="">like the rest</option>}
            <option value="false">no</option>
            <option value="true">yes</option>
          </select>
        )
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
        : <>
          {paint !== null && (
            <button ref={swatch} className="swatch" aria-label={`${label}: choose a color`} title="Choose a color" aria-expanded={open} aria-controls={open ? picker : undefined}
              data-empty={!paint || undefined} style={{ '--paint': gradient ? paint : `linear-gradient(${paint}, ${paint})` } as CSSProperties} onClick={() => setOpen(!open)} />
          )}
          {gradient ? <input aria-label={label} readOnly value={nameOf(value as Fill)} /> : <><Typed {...control} /><Choices {...control} /></>}
        </>}
      {children}
    </div>
  )
  if (paint === null || !open) return row
  const close = () => { setOpen(false); swatch.current!.focus() }
  return (
    <>
      {row}
      {field.kind === 'fill' ? <FillEditor id={picker} label={label} value={value as Fill | undefined} tokens={tokens} save={save} show={show} opened={control.opened} room={control.room} close={close} />
        : <Picker id={picker} label={label} color={paint} save={save} show={show} close={close} />}
    </>
  )
}
