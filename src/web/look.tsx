import '@fontsource-variable/inter/index.css'
import { invoke } from '@tauri-apps/api/core'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { Crop } from './generated/Crop.ts'
import type { Doc } from './generated/Doc.ts'
import { measure } from './measure.ts'
import { NodeView } from './NodeView.tsx'
import './styles.css'
import { grow } from './tree.ts'

// The page of the hidden window that draws one picture for an agent. src-tauri/src/look.rs opens and closes it.
// Nothing here may wait for requestAnimationFrame: it does not fire in a hidden window.
async function look() {
  const { doc, draw } = await invoke<{ doc: Doc; draw: string[] }>('look_design')
  const picture = document.getElementById('picture')!, world = document.getElementById('world')!
  const { branches, tokens } = grow(doc)
  let failed: unknown
  const root = createRoot(world, { onUncaughtError: (error) => { failed = error } })
  flushSync(() => root.render(draw.map((id) => <NodeView key={id} branch={branches.get(id)!} tokens={tokens} />)))
  if (failed) throw failed
  // Fonts start to load when the text is laid out.
  world.getBoundingClientRect()
  await document.fonts.ready
  const { x, y, w, h, scale } = await invoke<Crop>('look_measured', { drawing: measure() })
  Object.assign(picture.style, { width: `${w * scale}px`, height: `${h * scale}px` })
  world.style.transform = `scale(${scale}) translate(${-x}px, ${-y}px)`
  // WebKit cannot take a picture of a page whose layout is out of date, and does not bring it up to date itself.
  picture.getBoundingClientRect()
  await invoke('look_ready')
}
look().catch((error: unknown) => invoke('look_failed', { reason: error instanceof Error ? error.message : String(error) }))
