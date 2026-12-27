import { invoke } from '@tauri-apps/api/core'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { head } from './arrow.ts'
import type { Crop } from './generated/Crop.ts'
import type { Doc } from './generated/Doc.ts'
import type { Drawn } from './generated/Drawn.ts'
import { blurred, grown, rounds, shrink } from './glass.ts'
import { measure } from './measure.ts'
import { NodeView } from './NodeView.tsx'
import { resolve } from './token.ts'
import './fonts.css'
import './styles.css'
import { blends, grow, softness, type Tree } from './tree.ts'

// The page of the hidden window that draws one picture, for an agent or the list of designs. src-tauri/src/look.rs opens and closes it.
// Nothing here may wait for requestAnimationFrame: it does not fire in a hidden window.
/** How far a layer paints outside its box: its shadows, the head of an arrow, and the blur of it and of the frames around it. */
function spread(tree: Tree, id: string): number {
  const { node } = tree.branches.get(id)!
  const shadows = 'shadows' in node ? node.shadows.map((s) => Math.max(Math.abs(s.x), Math.abs(s.y)) + s.blur + s.spread) : []
  const pointed = node.type === 'line' ? head(resolve(tree.tokens, node.strokeWidth) as number).h / 2 : 0
  return Math.max(0, pointed, ...shadows) + 2 * softness(tree, id)
}

/** How many times smaller the picture is that shows what is behind words. */
const SMALLER = 2

/** Shows the part of the design that the picture is of, so large that WebKit gives it the right number of pixels. */
function show(picture: HTMLElement, { x, y, w, h, scale }: Crop, smaller = 1) {
  // WebKit takes the picture in the pixels of the screen, which can be smaller than those of the page.
  const zoom = scale / smaller / devicePixelRatio
  Object.assign(picture.style, { width: `${w * zoom}px`, height: `${h * zoom}px` })
  Object.assign((picture.firstElementChild as HTMLElement).style, { transform: `scale(${zoom}) translate(${-x}px, ${-y}px)` })
  // WebKit cannot take a picture of a page whose layout is out of date, and does not bring it up to date itself.
  picture.getBoundingClientRect()
}

/** Puts a blurred picture of what is behind it under every layer of glass, because WebKit leaves `backdrop-filter` out of pictures. */
async function frost(tree: Tree, drawing: Record<string, Drawn>, picture: HTMLElement, crop: Crop) {
  const layers = [...picture.querySelectorAll<HTMLElement>('[data-id]')]
  // Glass that blends, or is in something that does, sees nothing through it on the canvas either.
  const all = rounds(layers.map((el) => {
    const id = el.dataset.id!
    return { box: grown(drawing[id]!, spread(tree, id)), glass: blends(tree, id) ? 0 : Number(el.dataset.glass ?? 0) }
  }), crop)
  for (const { glass, hide } of all) {
    const blurs = glass.map((i) => Number(layers[i]!.dataset.glass)), smaller = shrink(Math.min(...blurs) * crop.scale)
    // Said of every layer, because one that is not hidden can be in a frame that is, and lie outside it.
    const hidden = new Set(hide)
    layers.forEach((el, i) => { el.style.visibility = hidden.has(i) ? 'hidden' : 'visible' })
    show(picture, crop, smaller)
    // Its width, then its pixels.
    const bytes = await invoke<ArrayBuffer>('look_behind', { shrink: smaller })
    const width = new DataView(bytes).getUint32(0, true), pixels = new Uint8ClampedArray(bytes, 4)
    for (const el of layers) el.style.visibility = ''
    show(picture, crop)
    const soft = new Map([...new Set(blurs)].map((blur) => [blur, new ImageData(blurred(pixels, width, blur * crop.scale / smaller), width)]))
    glass.forEach((i, at) => { layers[i] = pane(layers[i]!, soft.get(blurs[at]!)!, picture) })
  }
}

/** What the glass and what is in it have in common. The rest is only for what is in it. */
const SHARED = ['position', 'left', 'top', 'alignSelf', 'opacity', 'filter', 'rotate'] as const

/**
 * Puts a layer in a box of the same size, on top of what is behind it, and gives back that box. Not into the layer itself:
 * as with `backdrop-filter`, a layer in the glass that blends must not mix with what is behind the glass.
 */
function pane(el: HTMLElement, pixels: ImageData, picture: HTMLElement): HTMLElement {
  const box = document.createElement('div'), behind = document.createElement('div'), canvas = document.createElement('canvas')
  const { width, height } = getComputedStyle(el)
  for (const key of SHARED) { box.style[key] = el.style[key]; el.style[key] = '' }
  Object.assign(box.style, { width, height, flex: 'none' })
  Object.assign(el.style, { position: 'relative', width: '100%', height: '100%', isolation: 'isolate' })
  Object.assign(behind.style, { borderRadius: el.style.borderRadius, clipPath: el.style.clipPath })
  behind.className = 'behind'
  const corners = [[0, 0], [100, 0], [0, 100]].map(([left, top]) => {
    const corner = document.createElement('i')
    Object.assign(corner.style, { left: `${left}px`, top: `${top}px` })
    behind.append(corner)
    return corner
  })
  Object.assign(canvas, { width: pixels.width, height: pixels.height })
  canvas.getContext('2d', { willReadFrequently: true })!.putImageData(pixels, 0, 0)
  behind.append(canvas)
  el.replaceWith(box)
  box.append(behind, el)
  // Where the glass is in the picture, however it and the frames around it are turned. The canvas goes the other way.
  const [o, a, b] = corners.map((corner) => corner.getBoundingClientRect()) as [DOMRect, DOMRect, DOMRect]
  const back = new DOMMatrix([(a.x - o.x) / 100, (a.y - o.y) / 100, (b.x - o.x) / 100, (b.y - o.y) / 100, o.x, o.y]).inverse()
  Object.assign(canvas.style, { width: picture.style.width, height: picture.style.height, transform: back.toString() })
  return box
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
  // One that is missing does not hold up the rest: it has a pattern in its place.
  await Promise.all([document.fonts.ready, ...Array.from(world.querySelectorAll('img'), (photo) => photo.decode().catch(() => {}))])
  const drawing = measure()
  const { crop, unclear } = await invoke<{ crop: Crop; unclear: string[] }>('look_measured', { drawing })
  await frost(tree, drawing, picture, crop)
  if (unclear.length) {
    // Without these words, to see what is behind them. All at once, because they seldom lie over each other.
    const words = unclear.map((id) => world.querySelector<HTMLElement>(`[data-id="${id}"]`)!)
    for (const el of words) el.style.visibility = 'hidden'
    show(picture, crop, SMALLER)
    await invoke('look_words', { shrink: SMALLER })
    for (const el of words) el.style.visibility = ''
  }
  show(picture, crop)
  await invoke('look_ready')
}
look().catch((error: unknown) => invoke('look_failed', { reason: error instanceof Error ? error.message : String(error) }))
