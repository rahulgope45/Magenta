import { invoke } from '@tauri-apps/api/core'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { Crop } from './generated/Crop.ts'
import type { Doc } from './generated/Doc.ts'
import type { Drawn } from './generated/Drawn.ts'
import type { Picture } from './generated/Picture.ts'
import { isFrontClear, lookAt } from './clear.ts'
import { blurred, clear, grown, rounds, shrink } from './glass.ts'
import grainy from './grain.png'
import { measure } from './measure.ts'
import { NodeView } from './NodeView.tsx'
import { canBeClear } from './picture.ts'
import { place } from './place.ts'
import './fonts.css'
import './styles.css'
import { outline, size } from './sized.ts'
import { svg, type Photo } from './svg.ts'
import { alone, beyond, blends, grow, softness, type Tree } from './tree.ts'

// The page of the hidden window that draws a picture, or a few of one page for an agent, the list of designs or a file. src-tauri/src/look.rs opens and closes it.
// Nothing here may wait for requestAnimationFrame: it does not fire in a hidden window.
/** How far a layer paints outside its box, also with the blur of it and of the frames around it. */
const spread = (tree: Tree, id: string): number => Math.max(...beyond(tree, id)) + 2 * softness(tree, id)

/** What to draw: only one layer if it is exported alone, what is behind the design, whether it becomes a file, which has no room around it, whether that is an SVG, and whether an agent wants to know where everything is. */
type Task = { doc: Doc; alone: string | null; background: string; file: boolean; vector: boolean; places: boolean }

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
  // In the order of painting. What is in front of a photo comes after all that is in its frame, so glass in there does not see it.
  const layers = [...picture.querySelectorAll<HTMLElement>('[data-id], .front')]
  // Glass that blends, or is in something that does, sees nothing through it on the canvas either.
  const all = rounds(layers.map((el) => {
    const id = el.dataset.id
    if (!id) return { box: drawing[el.closest<HTMLElement>('[data-id]')!.dataset.id!]!, glass: 0 }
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
    const soft = new Map([...new Set(blurs)].map((blur) => [blur, new ImageData(clear(blurred(pixels, width, blur * crop.scale / smaller)), width)]))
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

/** The photos in the design, with all that is in them. One that is missing is left out. */
async function photos(tree: Tree, world: HTMLElement): Promise<Record<string, Photo>> {
  const found: Record<string, Photo> = {}, shown = new Map(Array.from(world.querySelectorAll<HTMLImageElement>('.photo img'), (img) => [img.closest<HTMLElement>('[data-id]')!.dataset.id!, img]))
  const clear = new Set<string>()
  for (const { node } of tree.branches.values()) {
    const img = node.type === 'frame' && node.picture && shown.get(node.id)
    if (!img || !img.naturalWidth) continue
    if (isFrontClear(node.picture!)) clear.add(node.id)
    found[node.picture!.file] ??= { data: await invoke<string>('look_photo', { file: node.picture!.file }), w: img.naturalWidth, h: img.naturalHeight, clear }
  }
  return found
}

/** Loads a picture that only the styles have, for which nothing in the page waits. */
async function ready(address: string) {
  const picture = new Image()
  picture.src = address
  await picture.decode()
}

/** Waits for the fonts and the pictures in the page. */
async function loaded(world: HTMLElement) {
  // Fonts start to load when the text is laid out.
  world.getBoundingClientRect()
  // One that is missing does not hold up the rest: it has a pattern in its place.
  const grain = world.querySelector('.grain') ? [grainy] : []
  const fronts = [...world.querySelectorAll<HTMLElement>('[data-front]')], files = new Set(fronts.map((el) => JSON.parse(el.dataset.front!) as Picture).filter(canBeClear).map(({ file }) => file))
  await Promise.all([document.fonts.ready, ...Array.from(files, lookAt), ...grain.map(ready), ...Array.from(world.querySelectorAll('img'), (photo) => photo.decode().catch(() => {}))])
  // Other letters can have made them larger, and nothing says so in a hidden window.
  for (const el of world.querySelectorAll<HTMLElement>('[data-sized]')) size(el)
  for (const el of fronts) outline(el)
  await Promise.all(Array.from(world.querySelectorAll<HTMLElement>('.under'), (el) => /url\("(.*?)"\)/.exec(el.style.maskImage)?.[1]).flatMap((mask) => (mask ? [ready(mask)] : [])))
}

async function look() {
  const task = await invoke<Task>('look_design')
  const picture = document.getElementById('picture')!
  let world = document.getElementById('world')!
  picture.style.background = task.background
  let failed: unknown
  const root = createRoot(world, { onUncaughtError: (error) => { failed = error } })
  const draw = ({ roots, tokens, styles }: Tree) => {
    flushSync(() => root.render(roots.map((branch) => <NodeView key={branch.node.id} branch={branch} tokens={tokens} styles={styles} />)))
    if (failed) throw failed
  }
  let tree = grow(task.doc)
  draw(tree)
  if (task.alone) {
    // In its place first, because what is around it can decide how large it is. That takes the right letters.
    await loaded(world)
    const { width, height } = getComputedStyle(world.querySelector(`[data-id="${task.alone}"]`)!)
    tree = alone(tree, task.alone, { w: parseFloat(width), h: parseFloat(height) })
    draw(tree)
  }
  await loaded(world)
  const drawing = measure(), placed = task.file || task.places ? place(tree, world) : {}
  if (task.places) for (const [id, { x, y, w, h, seen, reach }] of Object.entries(placed)) {
    const drawn = drawing[id]!
    drawn.place = [x, y, reach?.w ?? w, reach?.h ?? h]
    if (drawn.text && seen) drawn.text.letters = seen
  }
  const { pictures } = await invoke<{ pictures: { crop: Crop; unclear: string[] }[] }>('look_measured', { drawing, beyond: Object.fromEntries([...tree.branches.keys()].map((id) => [id, beyond(tree, id, { ink: placed[id]?.ink })])) })
  const { crop } = pictures[0]!
  if (task.vector) {
    await invoke('look_vector', { text: svg(tree, crop, placed, await photos(tree, world), world.querySelector('.grain') ? (await import('./grain.png?inline')).default : '') })
    return
  }
  // Glass does not hide the sharp picture under it where it can be seen through itself. So without anything behind the design,
  // there are two pictures, over white and over black, which together say how far one can see through. What blends
  // would mix with the white and the black.
  if (task.background === 'transparent' && world.querySelector('[data-glass]') && ![...tree.branches.keys()].some((id) => blends(tree, id))) {
    const again = world.cloneNode(true) as HTMLElement
    picture.style.background = '#fff'
    await frost(tree, drawing, picture, crop)
    show(picture, crop)
    await invoke('look_over_white')
    world.replaceWith(again)
    world = again
    await loaded(world)
    picture.style.background = '#000'
  }
  // What is put under glass is only right for one picture.
  const clean = pictures.length > 1 && world.querySelector('[data-glass]') ? world.cloneNode(true) as HTMLElement : null
  for (const [i, { crop, unclear }] of pictures.entries()) {
    if (i && clean) {
      const again = clean.cloneNode(true) as HTMLElement
      world.replaceWith(again)
      world = again
      await loaded(world)
    }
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
}
look().catch((error: unknown) => invoke('look_failed', { reason: error instanceof Error ? error.message : String(error) }))
