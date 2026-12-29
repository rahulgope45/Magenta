import { Component, useCallback, useRef, useState, type ReactNode } from 'react'
import { closeDesign, useClosing, useDesign } from './design.ts'
import { Editor } from './Editor.tsx'
import { StartScreen } from './StartScreen.tsx'

/** Without this, one error while drawing would leave an empty window. */
class Boundary extends Component<{ children: ReactNode }, { error: unknown }> {
  state = { error: null }
  static getDerivedStateFromError(error: unknown) { return { error } }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="start" role="alert">
        <h1>Magenta could not draw this</h1>
        <p>Your work is saved. {String(this.state.error)}</p>
        <button className="primary" onClick={() => void closeDesign().finally(() => location.reload())}>Back to all designs</button>
      </div>
    )
  }
}

export function App() {
  const [error, setError] = useState<string | null>(null)
  const fail = useCallback((e: unknown) => setError(String(e)), [])
  const shown = useDesign(fail)
  useClosing(fail)
  /** Shows why an action failed, until the next one that works. Says whether it worked. */
  const run = useCallback((action: Promise<unknown>) => action.then(() => { setError(null); return true }, (e) => { fail(e); return false }), [fail])
  const design = shown?.design
  const [name, setName] = useState(''), left = useRef<Element | null>(null)
  return (
    <>
      {error && <div className="error" role="alert"><p>{error}</p><button onClick={() => setError(null)}>Dismiss</button></div>}
      <Boundary key={design?.name}>
        {shown && (design ? <Editor design={design} revision={shown.revision} run={run} left={left} /> : <StartScreen run={run} name={name} setName={setName} left={left} />)}
      </Boundary>
    </>
  )
}
