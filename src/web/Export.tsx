import { useState } from 'react'
import { exportDesign, type Format } from './design.ts'
import type { Run } from './Editor.tsx'
import { lost } from './export.ts'
import type { Tree } from './tree.ts'

const FORMATS: Record<Format, string> = { png: 'PNG', jpeg: 'JPEG', svg: 'SVG' }
const SCALES = [1, 2, 3, 4]

/** Saves the selected layer, or all of the page if there is none, as a file. The format and size stay for the next layer. */
export function Export({ tree, id, hidden, run }: { tree: Tree; id: string | null; hidden: boolean; run: Run }) {
  const [format, setFormat] = useState<Format>('png'), [scale, setScale] = useState(1), [busy, setBusy] = useState(false)
  /** The last file, shown as long as the same thing is selected. */
  const [saved, setSaved] = useState<{ of: string; path: string } | null>(null), of = id ?? tree.page
  const start = async () => {
    setBusy(true)
    setSaved(null)
    const action = exportDesign(id, format, format === 'svg' ? 1 : scale)
    // Without a path, the user has changed their mind.
    if (await run(action)) { const path = await action; setSaved(path === null ? null : { of, path }) }
    setBusy(false)
  }
  return (
    <section hidden={hidden}>
      <h2>Export</h2>
      <label className="field"><span>Format</span>
        <select value={format} onChange={(e) => setFormat(e.target.value as Format)}>{Object.entries(FORMATS).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>
      </label>
      {format !== 'svg' && (
        <label className="field"><span>Size</span>
          <select value={scale} onChange={(e) => setScale(Number(e.target.value))}>{SCALES.map((n) => <option key={n} value={n}>{n}x</option>)}</select>
        </label>
      )}
      {format === 'svg' && lost(tree, id).map((message) => <p key={message} className="tip">{message}</p>)}
      <p className="acts"><button disabled={busy} onClick={start}>{busy ? 'Exporting…' : id !== null ? 'Export this layer' : tree.pages.length > 1 ? 'Export this page' : 'Export everything'}</button></p>
      {saved?.of === of && <p className="saved" role="status">Saved as {saved.path}</p>}
    </section>
  )
}
