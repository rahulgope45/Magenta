import { useEffect, useState } from 'react'
import { createDesign, designs, openDesign, type DesignInfo } from './design.ts'

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function StartScreen({ run }: { run: (action: Promise<void>) => Promise<boolean> }) {
  const [list, setList] = useState<DesignInfo[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [creating, setCreating] = useState(false)
  useEffect(() => {
    const load = () => void designs().then((found) => { setList(found); setProblem(null) }, (e) => setProblem(String(e)))
    load()
    // Files can come and go while the window is in the background.
    addEventListener('focus', load)
    return () => removeEventListener('focus', load)
  }, [])

  // A second Enter or click must not ask for the same design again, also not just before the new one appears.
  const blocked = creating || !name.trim()
  const create = async () => {
    if (blocked) return
    setCreating(true)
    if (await run(createDesign(name))) setName('')
    setCreating(false)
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
          <li key={design.name}>
            <button onClick={() => run(openDesign(design.name))}>
              <span>{design.name}</span>
              <time dateTime={new Date(design.modified).toISOString()}>{when.format(design.modified)}</time>
            </button>
          </li>
        ))}
      </ul>}
    </div>
  )
}
