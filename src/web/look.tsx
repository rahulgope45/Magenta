import '@fontsource-variable/inter/index.css'
import { invoke } from '@tauri-apps/api/core'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { Crop } from './generated/Crop.ts'
import type { Doc } from './generated/Doc.ts'
import type { Drawn } from './generated/Drawn.ts'
import { blurred, grown, rounds, shrink } from './glass.ts'
import { measure } from './measure.ts'
import { NodeView } from './NodeView.tsx'
import './styles.css'
import { grow, type Tree } from './tree.ts'

// The page of the hidden window that draws one picture for an agent. src-tauri/src/look.rs opens and closes it.
// Nothing here may wait for requestAnimationFrame: it does not fire in a hidden window.
/** How far a layer paints outside its box: its shadows, and the blur of it and of the frames around it. */
function spread({ branches, parents }: Tree, id: string): number {
  const { node } = branches.get(id)!
  let far = node.type === 'frame' ? Math.max(0, ...node.shadows.map((s) => Math.max(Math.abs(s.x), Math.abs(s.y)) + s.blur + s.spread)) : 0
  for (let at: string | null | undefined = id; at; at = parents.get(at)) far += 2 * branches.get(at)!.node.blur
  return far
}

/** Puts a blurred picture of what is behind it into every layer of glass, because WebKit leaves `backdrop-filter` out of pictures. */
async function frost(tree: Tree, drawing: Record<string, Drawn>, picture: HTMLElement, crop: Crop) {
  const layers = [...picture.querySelectorAll<HTMLElement>('[data-id]')]
  const all = rounds(layers.map((el) => {
    const id = el.dataset.id!
    return { box: grown(drawing[id]!, spread(tree, id)), glass: Number(el.dataset.glass ?? 0) }
  }), crop)
  for (const { glass, hide } of all) {
    for (const i of hide) layers[i]!.style.visibility = 'hidden'
    picture.getBoundingClientRect()
    const panes = glass.map((i) => layers[i]!), blurs = panes.map((el) => Number(el.dataset.glass))
    const smaller = shrink(Math.min(...blurs) * crop.scale)
    // Its width, then its pixels.
    const bytes = await invoke<ArrayBuffer>('look_behind', { shrink: smaller })
    const width = new DataView(bytes).getUint32(0, true), pixels = new Uint8ClampedArray(bytes, 4)
    for (const i of hide) layers[i]!.style.visibility = ''
    const soft = new Map([...new Set(blurs)].map((blur) => [blur, new ImageData(blurred(pixels, width, blur * crop.scale / smaller), width)]))
    panes.forEach((el, i) => pane(el, soft.get(blurs[i]!)!, picture))
  }
}

function pane(el: HTMLElement, pixels: ImageData, picture: HTMLElement) {
  const behind = document.createElement('div'), canvas = document.createElement('canvas'), tint = document.createElement('div')
  const corners = [[0, 0], [100, 0], [0, 100]].map(([left, top]) => {
    const corner = document.createElement('i')
    Object.assign(corner.style, { left: `${left}px`, top: `${top}px` })
    behind.append(corner)
    return corner
  })
  behind.className = 'behind'
  Object.assign(canvas, { width: pixels.width, height: pixels.height })
  canvas.getContext('2d', { willReadFrequently: true })!.putImageData(pixels, 0, 0)
  // The fill and an inner stroke lie over what is behind. In CSS both are under everything in the frame.
  Object.assign(tint.style, { background: el.style.background, boxShadow: el.style.boxShadow })
  el.style.background = 'none'
  behind.append(canvas, tint)
  el.prepend(behind)
  // Where the glass is in the picture, however it and the frames around it are turned. The canvas goes the other way.
  const [o, a, b] = corners.map((corner) => corner.getBoundingClientRect()) as [DOMRect, DOMRect, DOMRect]
  const back = new DOMMatrix([(a.x - o.x) / 100, (a.y - o.y) / 100, (b.x - o.x) / 100, (b.y - o.y) / 100, o.x, o.y]).inverse()
  Object.assign(canvas.style, { width: picture.style.width, height: picture.style.height, transform: back.toString() })
}

async function look() {
  const tree = grow(await invoke<Doc>('look_design'))
  const picture = document.getElementById('picture')!, world = document.getElementById('world')!
  const { roots, tokens, styles } = tree
  let failed: unknown
  const root = createRoot(world, { onUncaughtError: (error) => { failed = error } })
  flushSync(() => root.render(roots.map((branch) => <NodeView key={branch.node.id} branch={branch} tokens={tokens} styles={styles} />)))
  if (failed) throw failed
  // Fonts start to load when the text is laid out.
  world.getBoundingClientRect()
  await document.fonts.ready
  const drawing = measure()
  const { x, y, w, h, scale } = await invoke<Crop>('look_measured', { drawing })
  // WebKit takes the picture in the pixels of the screen, which can be smaller than those of the page.
  const zoom = scale / devicePixelRatio
  Object.assign(picture.style, { width: `${w * zoom}px`, height: `${h * zoom}px` })
  world.style.transform = `scale(${zoom}) translate(${-x}px, ${-y}px)`
  await frost(tree, drawing, picture, { x, y, w, h, scale })
  // WebKit cannot take a picture of a page whose layout is out of date, and does not bring it up to date itself.
  picture.getBoundingClientRect()
  await invoke('look_ready')
}
look().catch((error: unknown) => invoke('look_failed', { reason: error instanceof Error ? error.message : String(error) }))
