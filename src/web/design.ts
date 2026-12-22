import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { useEffect, useRef, useState } from 'react'
import type { Doc } from './generated/Doc.ts'
import type { Op } from './generated/Op.ts'
import { grow, type Tree } from './tree.ts'

export type DesignInfo = { name: string; modified: number }
type Current = { revision: number; design: { name: string; doc: Doc } | null }
export type Shown = { revision: number; design: { name: string; tree: Tree } | null }

// One function for each command in src-tauri/src/commands.rs. A failed one rejects with a message for the user.
export const designs = () => invoke<DesignInfo[]>('designs')
export const createDesign = (name: string) => invoke<void>('create_design', { name })
export const openDesign = (name: string) => invoke<void>('open_design', { name })
export const closeDesign = () => invoke<void>('close_design')
export const edit = (ops: Op[]) => invoke<void>('edit', { ops })
export const undo = () => invoke<void>('undo')
export const redo = () => invoke<void>('redo')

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
        latest.current = { revision, design: design && { name: design.name, tree: grow(design.doc, same) } }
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
