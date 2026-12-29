import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { useEffect, useRef, useState } from 'react'
import type { Doc } from './generated/Doc.ts'
import type { Op } from './generated/Op.ts'
import { queue } from './queue.ts'
import { grow, type Tree } from './tree.ts'
import { unsaved } from './unsaved.ts'

/** `preview` says whether there is a small picture of it, and whether it is of the design as it is now. */
export type DesignInfo = { name: string; modified: number; preview: 'none' | 'old' | 'new' }
type Current = { revision: number; design: { name: string; doc: Doc; /** The page that is shown. */ page: string } | null }
export type Shown = { revision: number; design: { name: string; tree: Tree } | null }

// The app runs each command on a thread of its own, so commands sent together could overtake each other.
const inOrder = queue()
const change = <T = void>(command: string, args?: Record<string, unknown>) => inOrder(() => invoke<T>(command, args))
const work = unsaved()
/** Saves what is being typed, and then runs a command that takes it away. Rejects once if that would lose work. */
const leaveWith = (command: string, args?: Record<string, unknown>) => {
  work.closing(document.querySelector('aside [aria-invalid="true"]') !== null)
  // Leaving a field saves what was typed in it.
  const field = document.activeElement
  // The list of pages keeps the focus, for the next key.
  if (field instanceof HTMLElement && !field.matches('.pages button')) field.blur()
  return inOrder(async () => {
    const objection = work.objection(command === 'show_page' ? 'page' : 'close')
    if (objection) throw objection
    await invoke(command, args)
  })
}

// One function for each command in src-tauri/src/commands.rs. A failed one rejects with a message for the user.
/** With `follow`, because something changed in the folder: null when it is gone now, and otherwise a new one is made. */
export const designs = (follow: boolean) => invoke<DesignInfo[] | null>('designs', { follow })
export const createDesign = (name: string) => change('create_design', { name })
export const openDesign = (name: string) => change('open_design', { name })
export const renameDesign = (name: string, to: string) => change('rename_design', { name, to })
export const duplicateDesign = (name: string) => change('duplicate_design', { name })
/** Moves it to the trash of the desktop. */
export const deleteDesign = (name: string) => change('delete_design', { name })
/** Makes the small picture of a design. Takes a moment, and holds nothing up. Answers with false if the design is empty. */
export const drawPreview = (name: string) => invoke<boolean>('draw_preview', { name })
export const closeDesign = () => leaveWith('close_design')
/** Answers with the revision that has the change. */
export const edit = (ops: Op[]) => inOrder(() => work.save(() => invoke<number>('edit', { ops })))
/** Shows another page. What goes to the top level goes there from now on, also from agents. */
export const showPage = (id: string) => leaveWith('show_page', { id })
export const undo = () => change('undo')
export const redo = () => change('redo')
/** Keeps a photo from anywhere on this computer, and answers with its short name. Nothing changes in the design. */
export const keepPicture = (path: string) => invoke<string>('keep_picture', { path })
/** The same for one that is not a file. */
export const keepPasted = (bytes: ArrayBuffer) => invoke<string>('keep_pasted', bytes)
export type Format = 'png' | 'jpeg' | 'svg'
/**
 * Saves one layer, or all of the open page for null, where the user chooses. Answers with that place, or with null if they changed their mind.
 * It has all changes that were made before, but holds up none while the user chooses.
 */
export const exportDesign = async (id: string | null, format: Format, scale: number) => {
  await inOrder(async () => {})
  return invoke<string | null>('export_design', { id, format, scale })
}
/** Tells agents what is selected. Nothing changes in the design. */
export const select = (ids: readonly string[]) => change('select', { ids })

/** Saves what is being typed when the user closes the window. `fail` hears why the window stays open. */
export function useClosing(fail: (error: unknown) => void) {
  useEffect(() => {
    const listening = listen('closing', () => leaveWith('leave').catch((e) => { fail(e); return invoke('stay') }))
    return () => { listening.then((stop) => stop(), () => {}) }
  }, [fail])
}

/** Runs `load` now, and `follow` each time a design comes, changes or goes while none is open. */
export function onDesigns(load: () => void, follow: () => void): () => void {
  // Listens before it asks, so that no change falls in between.
  const listening = listen('designs-changed', follow)
  listening.then(load, load)
  return () => { listening.then((stop) => stop(), () => {}) }
}

/** What the app has open, or null until it first answers. `fail` hears why it could not be shown. */
export function useDesign(fail: (error: unknown) => void) {
  const [shown, setShown] = useState<Shown | null>(null)
  const latest = useRef<Shown | null>(null)
  useEffect(() => {
    const refresh = async () => {
      try {
        const { revision, design } = await invoke<Current>('current')
        const old = latest.current
        // Answers can arrive out of order.
        if (old && old.revision >= revision) return
        const same = design && old?.design?.name === design.name ? old.design.tree : undefined
        latest.current = { revision, design: design && { name: design.name, tree: grow(design.doc, same, design.page) } }
        setShown(latest.current)
      } catch (e) {
        fail(`Could not show the design: ${e instanceof Error ? e.message : e}. The file is safe.`)
      }
    }
    // Listens before it asks, so that no change falls in between.
    const listening = listen('design-changed', refresh)
    listening.then(refresh, fail)
    return () => { listening.then((stop) => stop(), () => {}) }
  }, [fail])
  return shown
}
