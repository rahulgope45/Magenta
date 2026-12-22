import { useCallback, useState } from 'react'
import { useDesign } from './design.ts'
import { Editor } from './Editor.tsx'
import { StartScreen } from './StartScreen.tsx'

export function App() {
  const shown = useDesign()
  const [error, setError] = useState<string | null>(null)
  const fail = useCallback((e: unknown) => setError(String(e)), [])
  /** Shows why an action failed, until the next one that works. */
  const run = useCallback((action: Promise<void>) => { void action.then(() => setError(null), fail) }, [fail])
  return (
    <>
      {error && <div className="error" role="alert"><p>{error}</p><button onClick={() => setError(null)}>Dismiss</button></div>}
      {shown && (shown.design
        ? <Editor key={shown.design.name} design={shown.design} run={run} />
        : <StartScreen run={run} fail={fail} />)}
    </>
  )
}
