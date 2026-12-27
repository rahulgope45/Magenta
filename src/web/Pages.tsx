import { memo, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'
import { showPage } from './design.ts'
import { far, type Point } from './drag.ts'
import type { Fail, Run, Save } from './Editor.tsx'
import { Name, type Done } from './Layers.tsx'
import { newPage, reordered } from './pages.ts'
import { boxOf } from './measure.ts'
import { ids, type Tree } from './tree.ts'

type Props = {
  tree: Tree
  run: Run
  save: Save
  fail: Fail
  /** Whether the focus was moved with the Tab key, and not with a press. */
  tabbing: RefObject<boolean>
}
/** A page that is pressed, and that is dragged once the pointer goes far enough. */
type Press = { pointer: number; id: string; from: Point; dragging: boolean; to: number | null }

/** The pages of the design, above the layers of the one that is open. */
export const Pages = memo(function Pages({ tree, run, save, fail, tabbing }: Props) {
  const { pages, page } = tree, list = useRef<HTMLElement>(null), line = useRef<HTMLDivElement>(null), press = useRef<Press | null>(null), focus = useRef<string | null>(null)
  const [naming, setNaming] = useState<{ id: string; typed: string | null } | null>(null)
  const rows = () => [...list.current!.querySelectorAll<HTMLElement>('[data-page]')]
  const focusOn = (id: string) => rows().find((el) => el.dataset.page === id)?.querySelector<HTMLElement>('[aria-current]')?.focus()
  const show = (id: string) => { if (id !== page) void run(showPage(id)) }
  const add = async () => {
    const { id, name } = newPage(pages, ids(tree))
    if (await save([{ op: 'set_page', id, page: { name } }]) && await run(showPage(id))) focus.current = id
  }
  const remove = (id: string) => save([{ op: 'set_page', id, page: null }])
  const key = (e: KeyboardEvent<HTMLElement>, id: string) => {
    if (e.key === 'F2') return setNaming({ id, typed: null })
    if (e.key !== 'Delete' && e.key !== 'Backspace') return
    // Only someone who came here with the keyboard means the page.
    // One that is held down takes one page, and not the next ones too.
    if (pages.length === 1 || !tabbing.current || e.repeat) return
    const at = pages.findIndex((one) => one.id === id), next = pages[at - 1] ?? pages[at + 1]!
    void remove(id).then((worked) => { if (worked) focusOn(next.id) })
  }
  const named = (id: string, ...[name, how]: Parameters<Done>) => {
    setNaming(null)
    if (how === 'key') focus.current = id
    // What could not be saved is not thrown away, unless another name is being changed by then.
    if (name) void save([{ op: 'set_page', id, page: { name } }]).then((worked) => { if (!worked) setNaming((other) => other ?? { id, typed: name }) })
  }
  useLayoutEffect(() => {
    const row = rows().find((el) => el.dataset.page === focus.current)?.querySelector<HTMLElement>('[aria-current]')
    if (row) { focus.current = null; row.focus() }
  })
  // One that undo opens can be further down.
  useLayoutEffect(() => { rows().find((el) => el.dataset.page === page)?.scrollIntoView({ block: 'nearest' }) }, [page])
  useEffect(() => {
    if (!naming || pages.some(({ id }) => id === naming.id)) return
    setNaming(null)
    fail('This page was deleted while you were renaming it.')
  }, [pages, naming, fail])

  const end = () => {
    const p = press.current
    press.current = null
    line.current!.hidden = true
    for (const el of rows()) el.removeAttribute('data-dragged')
    if (p && list.current!.hasPointerCapture(p.pointer)) list.current!.releasePointerCapture(p.pointer)
  }
  // The place is counted in the list as it was.
  useEffect(end, [pages])
  const down = (e: PointerEvent) => {
    const id = (e.target as Element).closest('[data-page]')?.getAttribute('data-page')
    if (e.button === 0 && id && !press.current && !(e.target as Element).closest('input, .remove')) press.current = { pointer: e.pointerId, id, from: { x: e.clientX, y: e.clientY }, dragging: false, to: null }
  }
  const go = (e: PointerEvent) => {
    const p = press.current
    if (p?.pointer !== e.pointerId) return
    if (!e.buttons) return end()
    if (!(p.dragging ||= far(p.from, { x: e.clientX, y: e.clientY }))) return
    // Only now, because a click would go to the list otherwise.
    list.current!.setPointerCapture(e.pointerId)
    const from = pages.findIndex(({ id }) => id === p.id), found = reordered(rows().map(boxOf), from, e.clientY), box = list.current!.getBoundingClientRect()
    rows()[from]?.setAttribute('data-dragged', '')
    p.to = found?.index ?? null
    line.current!.hidden = !found
    if (found) line.current!.style.top = `${found.line - box.top + list.current!.scrollTop - 1}px`
  }
  const up = (e: PointerEvent) => {
    const p = press.current
    if (p?.pointer !== e.pointerId || e.button !== 0) return
    end()
    if (p.dragging && p.to !== null) void save([{ op: 'set_page', id: p.id, page: { index: p.to } }])
  }
  useEffect(() => {
    // Before the editor hears it, which would clear the selection.
    const escape = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape' && press.current?.dragging) { e.stopPropagation(); end() } }
    addEventListener('keydown', escape, true)
    return () => removeEventListener('keydown', escape, true)
  }, [])

  return (
    <nav ref={list} className="pages" aria-label="Pages" onPointerDown={down} onPointerMove={go} onPointerUp={up} onPointerCancel={end}>
      <h2>Pages<button aria-label="Add a page" title="Add a page" onClick={() => void add()}>+</button></h2>
      {pages.map(({ id, name }) => (
        <div key={id} className="layer page" data-page={id} data-selected={id === page || undefined} onClick={() => show(id)} onDoubleClick={() => setNaming({ id, typed: null })} onKeyDown={(e) => key(e, id)}>
          {naming?.id === id ? <Name name={name} label="Page name" typed={naming.typed} done={(...done) => named(id, ...done)} /> : (
            <>
              <button aria-current={id === page ? 'page' : 'false'} title={name}>{name}</button>
              {/* By the second press of a double-click, the cross of the next page is there. */}
              {pages.length > 1 && (
                <button className="remove" aria-label={`Delete ${name}`} title="Delete this page. Ctrl+Z brings it back" onDoubleClick={(e) => e.stopPropagation()}
                  onClick={(e) => { e.stopPropagation(); if (e.detail < 2) void remove(id) }}>
                  <svg viewBox="0 0 14 14" aria-hidden="true"><path d="M4 4l6 6M10 4l-6 6" /></svg>
                </button>
              )}
            </>
          )}
        </div>
      ))}
      <div ref={line} className="between" hidden />
    </nav>
  )
})
