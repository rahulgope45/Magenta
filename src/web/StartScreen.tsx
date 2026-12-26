import { useCallback, useEffect, useState } from 'react'
import { Card } from './Card.tsx'
import { createDesign, deleteDesign, designs, drawPreview, duplicateDesign, openDesign, renameDesign, type DesignInfo } from './design.ts'
import { drawer } from './previews.ts'

export function StartScreen({ run }: { run: (action: Promise<void>) => Promise<boolean> }) {
  const [list, setList] = useState<DesignInfo[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [creating, setCreating] = useState(false)
  /** The design that the user is asked about before it is deleted. */
  const [leaving, setLeaving] = useState<string | null>(null)
  const load = useCallback(() => designs().then((found) => { setList(found); setProblem(null) }, (e) => setProblem(String(e))), [])
  useEffect(() => {
    void load()
    // Files can come and go while the window is in the background.
    addEventListener('focus', load)
    return () => removeEventListener('focus', load)
  }, [load])
  const [pictures] = useState(() => drawer(drawPreview, (drawn) => {
    setList((now) => now && now.map((design) => (design.name === drawn.name && design.modified === drawn.modified ? { ...design, preview: 'new' } : design)))
  }))
  useEffect(() => { if (list) pictures.draw(list) }, [list, pictures])
  // Not while the user works in a design: it would only slow that down.
  useEffect(() => () => pictures.draw([]), [pictures])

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
          <Card key={design.name} design={design} open={() => void run(openDesign(design.name))}
            rename={(to) => manage(renameDesign(design.name, to))}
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
