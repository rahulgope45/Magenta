import { useEffect, useState } from 'react'
import { createDesign, designs, openDesign, type DesignInfo } from './design.ts'

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function StartScreen({ run, fail }: { run: (action: Promise<void>) => void; fail: (error: unknown) => void }) {
  const [list, setList] = useState<DesignInfo[] | null>(null)
  const [name, setName] = useState('')
  useEffect(() => {
    const load = () => void designs().then(setList, fail)
    load()
    // Files can come and go while the window is in the background.
    addEventListener('focus', load)
    return () => removeEventListener('focus', load)
  }, [fail])

  return (
    <div className="start">
      <h1>Designs</h1>
      <form onSubmit={(e) => { e.preventDefault(); run(createDesign(name)) }}>
        <label htmlFor="name">New design</label>
        <input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Name" autoComplete="off" autoFocus />
        <button className="primary" disabled={!name.trim()}>Create</button>
      </form>
      {list?.length === 0 && <p>No designs yet. Name your first one and press Enter. It is saved in the Magenta folder in your home folder.</p>}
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
