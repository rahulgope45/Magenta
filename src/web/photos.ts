import { listen, type Event } from '@tauri-apps/api/event'
import { useEffect, useRef, type RefObject } from 'react'
import type { View } from './Canvas.tsx'
import { keepPasted, keepPicture } from './design.ts'
import type { Fail } from './Editor.tsx'
import { address, type Photo, type Spot } from './picture.ts'

type Dragged = { paths?: string[]; position: { x: number; y: number } }

/** Loads a picture that is kept, so that it is there at once when it is put in the design. */
async function load(file: string): Promise<Photo> {
  const picture = new Image()
  picture.src = address(file)
  await picture.decode().catch(() => { throw `"${file}" could not be shown.` })
  return { file, w: picture.naturalWidth, h: picture.naturalHeight }
}

/** Lets the user drop and paste photos on the canvas. `put` saves them in the design. */
export function usePhotos(view: RefObject<View | null>, put: (spot: Spot, photos: Photo[]) => Promise<unknown>, fail: Fail) {
  const latest = useRef({ put, fail })
  useEffect(() => { latest.current = { put, fail } })
  useEffect(() => {
    /** Keeps each photo and puts them where they were dropped. Those that are none do not hold up the others. */
    const add = async (spot: Spot | null | undefined, photos: (() => Promise<string>)[]) => {
      if (!spot || !photos.length) return
      const kept: Photo[] = [], wrong: string[] = []
      // A large one takes half a second.
      document.body.dataset.busy = ''
      for (const keep of photos) await keep().then(load).then((photo) => kept.push(photo), (error) => wrong.push(String(error)))
      if (kept.length) await latest.current.put(spot, kept)
      delete document.body.dataset.busy
      if (wrong.length) latest.current.fail(wrong.join(' '))
    }
    // How many there are is only said at the start. The position is in pixels of the page, though Tauri has another name for it.
    let many = false
    const over = ({ payload: { paths, position } }: Event<Dragged>) => {
      if (paths) many = paths.length > 1
      const spot = view.current?.spot(position, many)
      view.current?.point(spot ? ('into' in spot ? spot.into : spot.parent) : null)
    }
    const listening = [
      listen('tauri://drag-enter', over), listen('tauri://drag-over', over),
      listen('tauri://drag-leave', () => view.current?.point(null)),
      listen<Dragged>('tauri://drag-drop', ({ payload: { paths = [], position } }) => {
        view.current?.point(null)
        void add(view.current?.spot(position, paths.length > 1), paths.map((path) => () => keepPicture(path)))
      }),
    ]
    const paste = (e: ClipboardEvent) => {
      const data = e.clipboardData
      if (!data || (e.target instanceof Element && e.target.closest('input, textarea'))) return
      const file = [...data.files].find(({ type }) => type.startsWith('image/'))
      if (file) return void add(view.current?.spot(null, false), [async () => keepPasted(await file.arrayBuffer())])
      // WebKit does not say which file it is.
      if (data.types.includes('text/uri-list')) latest.current.fail('A copied file cannot be pasted here. Drag it onto the canvas instead.')
    }
    addEventListener('paste', paste)
    return () => {
      for (const one of listening) one.then((stop) => stop(), () => {})
      removeEventListener('paste', paste)
    }
  }, [view])
}
