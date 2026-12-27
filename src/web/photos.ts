import { listen, type Event } from '@tauri-apps/api/event'
import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import type { View } from './Canvas.tsx'
import { keepPasted, keepPicture } from './design.ts'
import type { Fail } from './Editor.tsx'
import { address, type Photo, type Spot } from './picture.ts'
import { queue } from './queue.ts'

type Dragged = { paths?: string[]; position: { x: number; y: number } }

/** Loads a picture that is kept, so that it is there at once when it is put in the design. */
async function load(file: string): Promise<Photo> {
  const picture = new Image()
  picture.src = address(file)
  await picture.decode().catch(() => { throw `"${file}" could not be shown.` })
  return { file, w: picture.naturalWidth, h: picture.naturalHeight }
}

/** The photos that can be kept, for the file chooser. */
export const PHOTOS = 'image/jpeg,image/png,image/webp'

/** Lets the user drop and paste photos on the canvas. `put` saves them in the design. Gives back what adds chosen files. */
export function usePhotos(view: RefObject<View | null>, put: (spot: Spot, photos: Photo[]) => Promise<unknown>, fail: Fail) {
  const chosen = useRef<(files: File[]) => void>(() => {})
  const latest = useRef({ put, fail })
  // Before anyone who waited for a change to be on screen goes on.
  useLayoutEffect(() => { latest.current = { put, fail } })
  useEffect(() => {
    let closed = false
    /** Keeps each photo and puts them where they were dropped. Those that are none do not hold up the others. */
    const keepAll = async (find: () => Spot | null | undefined, photos: (() => Promise<Photo>)[]) => {
      const spot = closed ? null : find()
      if (!spot) return
      const kept: Photo[] = [], wrong: string[] = []
      // A large one takes half a second.
      document.body.dataset.busy = ''
      for (const keep of photos) {
        if (closed) break
        await keep().then((photo) => kept.push(photo), (error) => wrong.push(String(error)))
      }
      // Another design can be open by now.
      if (closed) wrong.push('The design was closed before its new photos were in it. Add them again.')
      else if (kept.length) await latest.current.put(spot, kept)
      delete document.body.dataset.busy
      if (wrong.length) latest.current.fail(wrong.join(' '))
    }
    // One after the other, because the next photos need names that the ones before did not take.
    const inOrder = queue()
    const add = (find: () => Spot | null | undefined, photos: (() => Promise<Photo>)[]) => void inOrder(() => keepAll(find, photos))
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
        const spot = view.current?.spot(position, paths.length > 1)
        if (paths.length) add(() => spot, paths.map((path) => () => keepPicture(path).then(load)))
      }),
    ]
    // They go where a pasted one would, because the pointer is on the button.
    chosen.current = (files) => add(() => view.current?.spot(null, files.length > 1),
      files.map((file) => async () => ({ ...await load(await keepPasted(await file.arrayBuffer())), name: file.name })))
    const paste = (e: ClipboardEvent) => {
      const data = e.clipboardData
      if (!data || (e.target instanceof Element && e.target.closest('input, textarea'))) return
      const file = [...data.files].find(({ type }) => type.startsWith('image/'))
      // Its place depends on what is selected, and that is the photo before it when the user pastes twice.
      if (file) return add(() => view.current?.spot(null, false), [() => file.arrayBuffer().then(keepPasted).then(load)])
      // WebKit does not say which file it is.
      if (data.types.includes('text/uri-list')) latest.current.fail('A copied file cannot be pasted here. Drag it onto the canvas instead.')
    }
    addEventListener('paste', paste)
    return () => {
      closed = true
      for (const one of listening) one.then((stop) => stop(), () => {})
      removeEventListener('paste', paste)
    }
  }, [view])
  return useCallback((files: File[]) => chosen.current(files), [])
}
