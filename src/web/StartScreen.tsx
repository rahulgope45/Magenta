import { useEffect, useMemo, useRef, useState } from 'react'
import { Card } from './Card.tsx'
import { createDesign, deleteDesign, designs, drawPreview, duplicateDesign, onDesigns, openDesign, renameDesign, type DesignInfo } from './design.ts'
import { drawer } from './previews.ts'
import { merged } from './queue.ts'

export function StartScreen({ run }: { run: (action: Promise<void>) => Promise<boolean> }) {
  const [list, setList] = useState<DesignInfo[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [creating, setCreating] = useState(false)
  /** The design that the user is asked about before it is deleted. */
  const [leaving, setLeaving] = useState<string | null>(null)
  const [pictures] = useState(() => drawer(drawPreview, (drawn, preview) => {
    setList((now) => now && now.map((design) => (design.name === drawn.name && design.modified === drawn.modified ? { ...design, preview } : design)))
  }))
  /** Whether this page is still shown. A list can come after the user has opened a design. */
  const here = useRef(false)
  // Many files can come at once.
  const load = useMemo(() => merged(() => designs().then((found) => {
    if (!here.current) return
    setList(found)
    setProblem(null)
    pictures.draw(found)
  }, (e) => setProblem(String(e)))), [pictures])
  useEffect(() => {
    here.current = true
    const stop = onDesigns(() => void load())
    // For a folder that cannot be watched, such as on some network disks.
    addEventListener('focus', load)
    return () => {
      here.current = false
      stop()
      removeEventListener('focus', load)
      // Not while the user works in a design: it would only slow that down.
      pictures.draw([])
    }
  }, [load, pictures])
  /** A number for each card, which stays when the design gets another name. Otherwise a press would end on a new card. */
  const cards = useRef({ last: 0, of: new Map<string, number>() })
  const card = (name: string) => {
    const { of } = cards.current
    if (!of.has(name)) of.set(name, ++cards.current.last)
    return of.get(name)!
  }

  // A second Enter or click must not ask for the same design again, also not just before the new one appears.
  const blocked = creating || !name.trim()
  const create = async () => {
    if (blocked) return
    setCreating(true)
    if (await run(createDesign(name))) setName('')
    setCreating(false)
  }
  /** Does something with a design in the list, and shows the list as it is after that. */
  const manage = async (action: Promise<void>) => {
    const worked = await run(action)
    await load()
    return worked
  }
  const rename = async (name: string, to: string) => {
    const worked = await manage(renameDesign(name, to).then(() => { cards.current.of.set(to, card(name)) }))
    // Only now, because until the new list is there the card is still shown under its old name.
    if (worked) cards.current.of.delete(name)
    return worked
  }

  return (
    <div className="start">
      <h1>Designs</h1>
      {problem && <div className="error" role="alert"><p>{problem}</p></div>}
      <form onSubmit={(e) => { e.preventDefault(); void create() }}>
        <label htmlFor="name">New design</label>
        <input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Name" autoComplete="off" autoFocus />
        <button className="primary" disabled={blocked}>Create</button>
      </form>
      {list?.length === 0 && <p>No designs yet. Name your first one and press Enter. Every change is saved as you work.</p>}
      {!!list?.length && <ul>
        {list.map((design) => (
          <Card key={card(design.name)} design={design} open={(name) => void run(openDesign(name))}
            rename={(to) => rename(design.name, to)}
            duplicate={() => void manage(duplicateDesign(design.name))}
            remove={() => setLeaving(design.name)} />
        ))}
      </ul>}
      {leaving !== null && (
        <dialog ref={(box) => { if (box && !box.open) box.showModal() }} aria-labelledby="leaving" onClose={() => setLeaving(null)}>
          <h2 id="leaving">Delete “{leaving}”?</h2>
          <p>It goes to the trash of your computer. You can put it back from there.</p>
          <form method="dialog">
            <button>Cancel</button>
            <button className="primary" onClick={() => void manage(deleteDesign(leaving))}>Delete</button>
          </form>
        </dialog>
      )}
    </div>
  )
}
