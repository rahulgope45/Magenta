import { useRef, useState } from 'react'
import type { DesignInfo } from './design.ts'
import { previewAddress } from './previews.ts'

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

type Actions = {
  open: () => void
  /** Says whether it worked. */
  rename: (to: string) => Promise<boolean>
  duplicate: () => void
  remove: () => void
}

/** One design in the list: a look at what is in it, its name, and what can be done with it. */
export function Card({ design, open, rename, duplicate, remove }: { design: DesignInfo } & Actions) {
  const { name, modified, preview } = design
  const [menu, setMenu] = useState(false)
  const [naming, setNaming] = useState(false)
  const more = useRef<HTMLButtonElement>(null)
  /** Closes the menu first, so that the focus is not in something that goes away. */
  const choose = (action: () => void) => () => { more.current?.focus(); setMenu(false); action() }
  // Leaving the field also comes after Enter and Escape, when it is taken away.
  const done = useRef(false)
  const save = async (field: HTMLInputElement) => {
    if (done.current) return
    done.current = true
    const to = field.value.trim()
    if (to && to !== name && !(await rename(to))) {
      // Still there with what was typed, next to the message that says why.
      done.current = false
      return
    }
    setNaming(false)
  }

  return (
    <li className="card">
      <button className="picture" onClick={open} aria-label={`Open ${name}`}>
        {preview === 'none' ? <span>{name.slice(0, 1).toUpperCase()}</span> : <img src={previewAddress(design)} alt="" draggable={false} />}
      </button>
      <div className="about">
        {naming
          ? <input aria-label="New name" defaultValue={name} maxLength={60} autoComplete="off" autoFocus onFocus={(e) => e.target.select()}
              onBlur={(e) => void save(e.target)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void save(e.currentTarget)
                if (e.key === 'Escape') { done.current = true; setNaming(false) }
              }} />
          : <strong title={name} onDoubleClick={() => { done.current = false; setNaming(true) }}>{name}</strong>}
        <time dateTime={new Date(modified).toISOString()}>{when.format(modified)}</time>
      </div>
      <div className="more" onKeyDown={(e) => { if (e.key === 'Escape') choose(() => {})() }}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setMenu(false) }}>
        <button ref={more} aria-label={`More for ${name}`} aria-expanded={menu} onClick={() => setMenu(!menu)}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="3" cy="8" r="1.4" /><circle cx="8" cy="8" r="1.4" /><circle cx="13" cy="8" r="1.4" /></svg>
        </button>
        {menu && <div className="menu">
          <button autoFocus onClick={choose(open)}>Open</button>
          <button onClick={choose(() => { done.current = false; setNaming(true) })}>Rename</button>
          <button onClick={choose(duplicate)}>Duplicate</button>
          <button onClick={choose(remove)}>Delete</button>
        </div>}
      </div>
    </li>
  )
}
