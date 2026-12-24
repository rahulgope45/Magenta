import type { Op } from './generated/Op.ts'
import type { Tree } from './tree.ts'

/** Where the window gets a picture from, at most 2,000 px large. src-tauri/src/pictures.rs answers it. */
export const address = (file: string) => `picture://localhost/${encodeURIComponent(file)}`

type Size = { w: number; h: number }
/** A picture that is kept, and how large it is. */
export type Photo = Size & { file: string }
/** Where photos go: into a frame that is there, or into new ones at a point in `parent`. In a row or column that is `index`. */
export type Spot = { into: string } | { parent: string | null; x: number; y: number; /** The size of the parent. */ room: Size | null; index?: number }

/** The longest side of a new photo. */
const LONGEST = 800
/** How far a photo is from the one before it, when several are dropped together. */
const STEP = 24

export function fit({ w, h }: Size, room: Size): Size {
  const scale = Math.min(1, room.w / w, room.h / h), side = (length: number) => Math.max(1, Math.round(length * scale))
  return { w: side(w), h: side(h) }
}

/** What puts photos in a design, as one step, and the layer to select after that. */
export function photoOps(tree: Tree, spot: Spot, photos: Photo[]): { ops: Op[]; id: string } {
  if ('into' in spot) return { id: spot.into, ops: photos.slice(0, 1).map(({ file }) => ({ op: 'update', id: spot.into, props: { picture: { file } } })) }
  const { parent, room, index } = spot, taken = new Set(tree.branches.keys()), flows = index !== undefined
  let id = ''
  const ops = photos.map((photo, i) => {
    for (let n = 1; !id || taken.has(id); n++) id = n === 1 ? 'photo' : `photo-${n}`
    taken.add(id)
    // A row or column grows with what is in it, so only its width is a limit.
    const size = fit(photo, { w: Math.min(LONGEST, room?.w ?? LONGEST), h: flows ? LONGEST : Math.min(LONGEST, room?.h ?? LONGEST) })
    const start = (at: number, length: number, all: number | undefined) => {
      const free = Math.round(at - length / 2) + i * STEP
      return all === undefined ? free : Math.max(0, Math.min(free, Math.floor(all - length)))
    }
    const place = flows ? {} : { x: start(spot.x, size.w, room?.w), y: start(spot.y, size.h, room?.h) }
    const node = { id, name: photo.file.replace(/\.\w+$/, ''), type: 'frame', ...place, ...size, picture: { file: photo.file } }
    // Rust fills in the rest.
    return { op: 'create', parent, ...(flows && { index: index + i }), node } as unknown as Op
  })
  return { ops, id }
}
