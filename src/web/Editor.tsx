import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { moved, typist, type Writing } from './accents.ts'
import type { Mark } from './Accents.tsx'
import { Canvas, type Painted, type Spots, type View } from './Canvas.tsx'
import { clipOf, KIND, pasted, readClip, type Clip, type Pasted } from './copy.ts'
import { closeDesign, edit, redo, select, undo, type Shown } from './design.ts'
import type { Point } from './drag.ts'
import { beside, frame, freeId, isPen, next as another, toolFor, type New, type Tool } from './draw.ts'
import type { Accent } from './generated/Accent.ts'
import type { Move } from './generated/Move.ts'
import type { Op } from './generated/Op.ts'
import { area } from './gradient.ts'
import { affects, bounds, fitted, grouped, snug, stretched, unbound, ungrouped } from './group.ts'
import { LOOKS, type Look, type Pen } from './pen.ts'
import { PHOTOS, usePhotos } from './photos.ts'
import { photoOps } from './picture.ts'
import { Layers } from './Layers.tsx'
import { around } from './layers.ts'
import { Pages } from './Pages.tsx'
import { arrow, inLine, nudged, stepped } from './nudge.ts'
import { onPage } from './pages.ts'
import { Panel } from './Panel.tsx'
import { queue } from './queue.ts'
import { Menu, Toolbar } from './Toolbar.tsx'
import { isRulerKey } from './ruler.ts'
import { anchor, scaled } from './scale.ts'
import { outermost, toggled } from './several.ts'
import { applied, ids as taken, overlay, withNew, type Preview, type Tree } from './tree.ts'
import { zoomFor, type Zoom } from './zoom.ts'
import type { GroupNode, Node } from './node.ts'

/** Does an action, and shows why if it fails. Says whether it worked. */
export type Run = (action: Promise<unknown>) => Promise<boolean>
/** Saves properties of one node. Says whether it worked. */
export type Change = (id: string, props: Record<string, unknown>) => Promise<boolean>

/** Saves properties of several nodes as one step. Says whether it worked. */
export type ChangeAll = (changes: Preview[]) => Promise<boolean>

/** Saves a new layer, which is drawn at once, and selects it unless `keep` is false. Says whether it worked. */
export type Create = (made: New, keep?: boolean) => Promise<boolean>
/** Saves changes that are not drawn before that. Answers once they are on screen, or with false if they were refused. */
export type Save = (ops: Op[]) => Promise<boolean>
/** Tells the user what went wrong. */
export type Fail = (message: string) => void

const ZOOMS: [name: string, to: Zoom, keys?: string][] = [
  ['Zoom in', 'in', 'Ctrl +'], ['Zoom out', 'out', 'Ctrl −'], ['Show everything', 'all', 'Shift 1'], ['Show selection', 'selection', 'Shift 2'],
  ['50%', 0.5], ['100%', 'full', 'Ctrl 0'], ['200%', 2],
]

/** Whether the user wants rulers. Kept in the window's own storage, because it is not part of a design. */
const NO_RULERS = 'no-rulers'

type Pending = { preview: Preview | Preview[]; until: number; saving: boolean }

type Props = {
  design: NonNullable<Shown['design']>
  revision: number
  run: Run
  /** The field that the user was typing in when an agent opened this design. */
  left: RefObject<Element | null>
}

export function Editor({ design, revision, run, left }: Props) {
  const { name } = design
  // New layers, each until the revision that has it is shown. Apart from `pending`, so that they stay when the user goes on at once.
  const [made, setMade] = useState<{ preview: Preview; until: number }[]>([])
  const tree = useMemo(() => withNew(design.tree, made.filter(({ until }) => revision < until).map(({ preview }) => preview)), [design.tree, made, revision])
  /** What has its color open in the panel, the last one opened at the end. */
  const [painted, setPainted] = useState<readonly Painted[]>([])
  // `until` is the revision that has the change. Until it is shown, the preview stays, so that nothing jumps back.
  const [pending, setPending] = useState<Pending | null>(null)
  const preview = pending && revision < pending.until ? pending.preview : null
  // The panel shows a change once it is being saved. During a drag it would only slow the drag down.
  const saving = pending?.saving ? preview : null, settled = useMemo(() => overlay(tree, saving), [tree, saving])
  /** Where the canvas of each page is, until the design is closed. */
  const spots = useRef<Spots>(new Map())
  const [rulers, setRulers] = useState(() => localStorage.getItem(NO_RULERS) === null)
  const measure = useCallback(() => {
    if (rulers) localStorage.setItem(NO_RULERS, '')
    else localStorage.removeItem(NO_RULERS)
    setRulers(!rulers)
  }, [rulers])
  const view = useRef<View>(null), percent = useRef<HTMLSpanElement>(null)

  const [chosen, setChosen] = useState<readonly string[]>([])
  /** The same list for as long as the same layers are selected, because the window is drawn again for another one. */
  const setSelection = useCallback((next: readonly string[]) => setChosen((old) => (old.length === next.length && old.every((id, i) => id === next[i]) ? old : next)), [])
  // A deleted layer comes back selected with undo.
  const selection = useMemo(() => (chosen.every((id) => settled.branches.has(id)) ? chosen : chosen.filter((id) => settled.branches.has(id))), [chosen, settled])
  const selected = selection.length === 1 ? selection[0]! : null

  // What was drawn over the page before has no place on this one.
  useLayoutEffect(() => setPending(null), [tree.page])
  const setPreview = useCallback((next: Preview | Preview[] | null) => setPending(next && { preview: next, until: Infinity, saving: false }), [])
  const saved = useRef(tree)
  useLayoutEffect(() => { saved.current = tree }, [tree])
  /** What the user sees by now, also when it is still on its way. */
  const choice = useRef({ tree: settled, selection })
  useLayoutEffect(() => { choice.current = { tree: settled, selection } })
  const [mark, setMark] = useState<Mark | null>(null)
  /** A text that is being typed in: the layer as it was, and who follows its accents. */
  const written = useRef<{ node: Node; field: ReturnType<typeof typist> } | null>(null)
  const writing = useCallback((id: string): Writing => ({
    // Remembered, also when the field is gone in which they were selected.
    mark: (text, { start, end }) => {
      const words = text.slice(start, end)
      setMark((now) => (now?.id === id && now.start === start && now.end === end && now.words === words ? now : { id, start, end, words }))
    },
    typing: (text, caret, history) => {
      const node = saved.current.branches.get(id)?.node
      if (node?.type !== 'text') return
      if (written.current?.node !== node) written.current = { node, field: typist(node.text, node.accents) }
      written.current.field.typed(text, caret, history)
    },
    fresh: () => { written.current = null },
  }), [])
  /** The design as it will be, drawn only to measure it. */
  const [trial, setTrial] = useState<Tree | null>(null)
  /** The changes that are on their way, and the revision that has the last one. */
  const flying = useRef({ count: 0, until: 0 }), latest = useRef(revision)
  const send = useCallback(async (ops: Op[]): Promise<number> => {
    flying.current.count++
    const action = edit(onPage(ops, saved.current.page)), worked = await run(action), until = worked ? await action : 0
    flying.current = { count: flying.current.count - 1, until: Math.max(flying.current.until, until) }
    return until
  }, [run])
  /**
   * Adds what makes the groups around these changes fit. They are drawn for a moment that nobody sees, because only the
   * window knows how large things are. Not on top of a change that is not shown yet, which it would undo: the next one makes up for that.
   */
  const fit = useCallback((ops: Op[]): Op[] => {
    const { count, until } = flying.current
    if (!view.current || count || until > latest.current || !affects(saved.current, ops)) return ops
    flushSync(() => setTrial(applied(saved.current, ops)))
    try { return fitted(saved.current, ops, view.current.where) } finally { setTrial(null) }
  }, [])
  /** Saves changes of properties, and draws them until the design has them. */
  const sent = useCallback(async (changes: Preview[], ops: Op[]) => {
    const all = fit(ops)
    const mine: Pending = { preview: [...changes, ...all.slice(ops.length).flatMap((op) => (op.op === 'update' ? [{ id: op.id, props: op.props as Preview['props'] }] : []))], until: Infinity, saving: true }
    setPending(mine)
    const until = await send(all)
    // Unless the user is already changing something else.
    setPending((now) => (now === mine ? { ...mine, until } : now))
    return until > 0
  }, [send, fit])
  const room = useCallback((id: string) => { const { tree } = choice.current; return area(tree.branches.get(id)!.node, view.current!.where(id), tree.tokens) }, [])
  const changeAll: ChangeAll = useCallback((changes) => {
    if (!changes.length) { setPending(null); return Promise.resolve(true) }
    return sent(changes, changes.map(({ id, props }) => ({ op: 'update', id, props })))
  }, [sent])
  const change: Change = useCallback(async (id, props) => {
    const node = saved.current.branches.get(id)?.node
    // Accents stay on the words they were on, which Rust cannot know.
    const accents: { accents?: Accent[] } = {}
    if (node?.type === 'text' && node.accents.length && typeof props.text === 'string') {
      const typed = written.current?.node === node ? written.current.field.accents(props.text) : null
      accents.accents = typed ?? moved(node.text, props.text, node.accents)
    }
    // Out of its row or column, a layer stays where it is and as large as it is.
    const own = props.free === true && node && !node.free && view.current ? unbound(saved.current, id, view.current.where) : {}
    const changed = Object.entries({ ...own, ...accents, ...props })
    if (!changed.length) { setPending(null); return true }
    const { w, h } = props
    if (node?.type === 'group' && [w, h].some((side) => typeof side === 'number' && side > 0)) {
      const { where } = view.current!, base = snug(choice.current.tree, id, where), { x, y, w, h } = base.branches.get(id)!.node as GroupNode
      return changeAll(stretched(base, id, { x, y, w, h, ...props }, where))
    }
    // Null asks for the default, which only Rust knows.
    const drawn = { id, props: Object.fromEntries(changed.filter(([, value]) => value !== null)) }
    // Also when it looks the same as before: an earlier change may still be on its way. Rust skips what changes nothing.
    return sent([drawn], [{ op: 'update', id, props: Object.fromEntries(changed) }])
  }, [sent, changeAll])

  /** Who waits for which revision to be on screen. */
  const waiting = useRef<{ until: number; go: () => void }[]>([])
  useLayoutEffect(() => {
    latest.current = revision
    const ready = waiting.current.filter(({ until }) => until <= revision)
    waiting.current = waiting.current.filter(({ until }) => until > revision)
    ready.forEach(({ go }) => go())
  }, [revision])
  const save: Save = useCallback(async (ops) => {
    const until = await send(ops)
    if (!until) return false
    // Until then a field keeps what was typed, so that the old value does not come back for a moment.
    if (until > latest.current) await new Promise<void>((go) => waiting.current.push({ until, go }))
    return true
  }, [send])

  const node = selected ? settled.branches.get(selected)?.node as { [key in Painted]?: unknown } | undefined : undefined
  const aimed = painted.findLast((key) => typeof node?.[key] === 'object') ?? null
  /** One after the other, each once the one before is on screen: what these do depends on that. */
  const [inTurn] = useState(queue)
  const reorder = useCallback((moves: Move[]) => void send(moves.map((move) => ({ op: 'move', ...move }))), [send])
  const drop: Save = useCallback((ops) => save(fit(ops)), [save, fit])
  /** Deletes layers. They are selected again if that was refused. */
  const remove = useCallback(async (ids: string[]) => {
    setChosen((now) => (now.some((id) => ids.includes(id)) ? now.filter((id) => !ids.includes(id)) : now))
    if (!(await save(fit(ids.map((id) => ({ op: 'delete', id })))))) setChosen((now) => (now.length ? now : ids))
  }, [save, fit])
  /** An arrow key that is held down: the design as it was, and how far the layers have gone. */
  const held = useRef<{ tree: Tree; ids: readonly string[]; by: Point } | null>(null)
  const nudge = useCallback((by: Point, repeat: boolean) => {
    const { tree, selection } = choice.current
    if (!held.current) {
      // One place for each press, because nobody can see where a row goes at the speed of a key.
      if (inLine(tree, selection)) {
        if (!repeat) void inTurn(async () => { const moves = stepped(choice.current.tree, selection, by); if (moves.length) await save(moves.map((move) => ({ op: 'move', ...move }))) })
        return
      }
      held.current = { tree, ids: selection, by: { x: 0, y: 0 } }
    }
    const { x, y } = held.current.by
    held.current.by = { x: x + by.x, y: y + by.y }
    setPreview(nudged(held.current.tree, held.current.ids, held.current.by))
  }, [save, inTurn, setPreview])
  /** Saves where the arrow keys have moved the layers, as one step. */
  const settle = useCallback(() => {
    const { tree, ids, by } = held.current ?? {}
    held.current = null
    // An agent can have deleted some of them.
    if (tree && ids && by) void changeAll(nudged(tree, ids, by).filter(({ id }) => saved.current.branches.has(id)))
  }, [changeAll])
  useEffect(() => {
    const up = (e: KeyboardEvent) => { if (e.key.startsWith('Arrow')) settle() }
    // Whatever else the user does comes after it.
    const other = (e: KeyboardEvent) => { if (!e.key.startsWith('Arrow') && e.key !== 'Shift') settle() }
    addEventListener('keyup', up)
    addEventListener('keydown', other, true)
    addEventListener('pointerdown', settle, true)
    addEventListener('blur', settle)
    return () => { removeEventListener('keyup', up); removeEventListener('keydown', other, true); removeEventListener('pointerdown', settle, true); removeEventListener('blur', settle) }
  }, [settle])
  /** Selects what the user pressed on the canvas, and shows it in the layer list even if it was selected already. */
  const [picked, setPicked] = useState(0)
  const pick = useCallback((ids: readonly string[]) => { setSelection(ids); setPicked((times) => times + 1) }, [setSelection])
  /** Selects a layer in the list, or with `more` adds it or takes it out. */
  const list = useCallback((id: string, more: boolean) => setSelection(more ? toggled(choice.current.tree, choice.current.selection, id) : [id]), [setSelection])
  const [tool, setTool] = useState<Tool>('select'), pen = isPen(tool) ? tool : null
  /** How the pencil and the brush draw, for the next lines too. */
  const [looks, setLooks] = useState(LOOKS)
  const setLook = useCallback((pen: Pen, look: Look) => setLooks((all) => ({ ...all, [pen]: look })), [])
  const create: Create = useCallback(async ({ node, place }, keep = true) => {
    const { id } = node, ops = fit([{ op: 'create', ...place, node }]), mine = { preview: { id, props: node, place }, until: Infinity }
    setPending(null)
    setMade((all) => [...all.filter(({ until }) => latest.current < until), mine])
    if (keep) pick([id])
    const until = await send(ops)
    setMade((all) => all.map((one) => (one === mine ? { ...mine, until } : one)))
    if (!until) setChosen((now) => (now.includes(id) ? now.filter((other) => other !== id) : now))
    return until > 0
  }, [send, fit, pick])
  /** Puts what is selected in a group, or takes the selected groups apart. */
  const group = useCallback(async () => {
    const ids = outermost(settled, selection), id = freeId(taken(settled), 'group')
    if (ids.length && await save(fit(grouped(settled, ids, id, view.current!.where)))) pick([id])
  }, [settled, selection, save, fit, pick])
  const ungroup = useCallback(async () => {
    const { ops, ids } = ungrouped(settled, outermost(settled, selection), view.current!.where)
    if (ops.length && await save(fit(ops))) pick(ids)
  }, [settled, selection, save, fit, pick])
  /** Makes what is selected this many times as large, around its middle. */
  const scale = useCallback((by: number) => {
    const ids = outermost(settled, selection), { where } = view.current!, box = bounds(ids.map((id) => { const at = where(id); return { ...at, rotation: at.angle, middle: anchor(at, null) } }))
    return box ? changeAll(scaled(settled, ids, by, anchor({ ...box, angle: 0 }, null), where)) : Promise.resolve(false)
  }, [settled, selection, changeAll])
  /** What was pasted last, which the next copy does not go into. */
  const recent = useRef<Pasted>(undefined)
  /** Puts copies in the design. Without a clip, of what is selected, next to it. */
  const paste = useCallback((copied?: Clip) => void inTurn(async () => {
    const { tree, selection } = choice.current
    // The design can be closed by now.
    if (!view.current || !(copied || selection.length)) return
    const { where } = view.current, clip = copied ?? clipOf(tree, selection, where, name)
    const { ops, ids, into } = pasted(tree, clip, { design: name, selection: copied ? selection : [], recent: recent.current }, where)
    if (!(await save(fit(ops)))) return
    recent.current = { ids, into }
    // Another page can be open by now.
    if (!ids.every((id) => saved.current.branches.has(id))) return
    // At once, because the next one goes by what is selected.
    flushSync(() => pick(ids))
    view.current?.show(ids[0]!)
  }), [name, save, fit, pick, inTurn])
  useEffect(() => {
    /** In a field, and while words are selected in it, the window itself copies. */
    const typing = (e: ClipboardEvent) => e.target instanceof Element && e.target.closest('input, textarea') !== null
    const copy = (e: ClipboardEvent) => {
      const { tree, selection } = choice.current
      if (typing(e) || !e.clipboardData || !selection.length) return
      // Words that are selected in the panel or in a message are what the user means.
      if (getSelection()?.isCollapsed === false) return
      // There, Delete does not mean the layers either.
      if (e.type === 'cut' && (e.target as Element).closest?.('.pages, dialog')) return
      e.preventDefault()
      const clip = clipOf(tree, selection, view.current!.where, name), words = clip.layers.map(({ branch: { node } }) => (node.type === 'text' ? node.text : null))
      e.clipboardData.setData(KIND, JSON.stringify(clip))
      // For other programs.
      if (words.every((text) => text !== null)) e.clipboardData.setData('text/plain', words.join('\n'))
      // At once, because WebKit can ask twice.
      if (e.type !== 'cut') return
      flushSync(() => setSelection([]))
      void inTurn(() => remove([...selection]))
    }
    const insert = (e: ClipboardEvent) => {
      const clip = typing(e) ? null : readClip(e.clipboardData?.getData(KIND) ?? '')
      if (!clip) return
      e.preventDefault()
      paste(clip)
    }
    addEventListener('copy', copy)
    addEventListener('cut', copy)
    addEventListener('paste', insert)
    return () => { removeEventListener('copy', copy); removeEventListener('cut', copy); removeEventListener('paste', insert) }
  }, [name, remove, paste, inTurn, setSelection])
  /** Adds a frame of this size next to the others, and shows it. */
  const ready = async ({ name, w, h }: { name: string; w: number; h: number }) => {
    const { id, name: free } = another(taken(settled), name)
    setTool('select')
    if (await create({ node: frame(id, free, { ...beside(view.current!.frames()), w, h }), place: { parent: null } })) view.current?.show(id)
  }
  /** Adds one like the frame that the user works in, or else the last one. Without any, the user picks a size. */
  const again = () => {
    const at = selection[0], top = at && (around(settled, at).at(-1) ?? at)
    const node = [settled.roots.find((branch) => branch.node.id === top), ...settled.roots.toReversed()].find((branch) => branch?.node.type === 'frame')?.node
    if (!node) return
    const { w, h } = view.current!.where(node.id)
    void ready({ name: node.name, w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) })
  }
  const chooser = useRef<HTMLInputElement>(null)
  const choose = useCallback((next: Tool | 'image') => {
    // The panel is for the pen then.
    if (next !== 'image' && isPen(next)) setSelection([])
    setTool(next === 'image' ? 'select' : next)
    if (next === 'image') chooser.current!.click()
  }, [setSelection])
  const trace = useCallback((on: boolean) => setTool(on ? 'around' : 'select'), [])
  const point = useCallback((id: string | null) => view.current?.point(id), [])
  const fail: Fail = useCallback((message) => void run(Promise.reject(message)), [run])

  /** Whether the design is open. The canvas can go away before that, with its page. */
  const here = useRef(false)
  useLayoutEffect(() => { here.current = true; return () => { here.current = false } }, [])
  const lost: Fail = useCallback((message) => { if (here.current) fail(message) }, [fail])

  const addPhotos = usePhotos(view, async (spot, photos) => {
    const { ops, id } = photoOps(tree, spot, photos)
    // Another page can be open by now.
    if (await save(fit(ops)) && saved.current.branches.has(id)) pick([id])
  }, fail)

  // The user is not waiting for this, and whatever breaks it also breaks their next action, which says so.
  useEffect(() => { select(chosen).catch(() => {}) }, [chosen])
  /** The field that had the focus last, until the user presses something else. */
  const field = useRef<Element | null>(null)
  /** Whether the user goes through the window with Tab. `:focus-visible` is no help: any key turns it on, also after a click. */
  const tabbing = useRef(false)
  /** Whether an agent opened this design while the user typed on the start screen, and nothing was pressed since. */
  const interrupted = useRef(false)
  useLayoutEffect(() => {
    field.current = left.current
    interrupted.current = left.current !== null
    left.current = null
  }, [left])
  useEffect(() => {
    const focus = (e: FocusEvent) => { interrupted.current = false; field.current = (e.target as Element).closest('aside :is(input, textarea, select), nav input') }
    const press = () => { interrupted.current = false; field.current = null; tabbing.current = false }
    addEventListener('focusin', focus)
    addEventListener('pointerdown', press, true)
    return () => { removeEventListener('focusin', focus); removeEventListener('pointerdown', press, true) }
  }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (tool === 'select') setSelection([])
        else setTool('select')
      }
      // Not the name of the key, which WebKit on Linux does not know for Shift+Tab.
      if (e.code === 'Tab') tabbing.current = true
      const target = e.target instanceof Element ? e.target : document.body
      // In the panel these keys are for its fields, and in the list of pages for a page. An agent can take away the one that is typed in, and then they do nothing.
      if ((e.key === 'Delete' || e.key === 'Backspace') && !target.closest('input, textarea, select, aside, .pages') && field.current?.isConnected !== false) {
        // Someone who goes through the list with the keyboard means the layer they are at.
        const at = tabbing.current && target.closest('[data-layer]')?.getAttribute('data-layer'), ids = outermost(tree, at ? [at] : selection)
        if (!ids.length) return
        e.preventDefault()
        return void remove(ids)
      }
      const by = arrow(e)
      if (by && selection.length && !target.closest('input, textarea, select, aside, dialog, .pages, .tools') && field.current?.isConnected !== false) {
        // The list of layers would scroll.
        e.preventDefault()
        return nudge(by, e.repeat)
      }
      const zoom = zoomFor(e)
      if (zoom && !target.closest('input, textarea, select, dialog') && field.current?.isConnected !== false) {
        e.preventDefault()
        return view.current?.zoom(zoom)
      }
      // Whoever goes through the window with Tab presses a button with it.
      if (e.code === 'Space' && !(e.ctrlKey || e.metaKey || e.altKey) && !target.closest(tabbing.current ? 'input, textarea, select, dialog, button, [tabindex]' : 'input, textarea, select, dialog') && field.current?.isConnected !== false) {
        e.preventDefault()
        return view.current?.hand(true)
      }
      if (isRulerKey(e) && !target.closest('input, textarea, select, dialog') && field.current?.isConnected !== false) return e.repeat ? undefined : measure()
      const chosen = toolFor(e)
      // Also not in a list, where a letter goes to a word, or after the field that was typed in went away.
      if (chosen && !target.closest('input, textarea, select, dialog') && field.current?.isConnected !== false) return choose(chosen)
      if (!(e.ctrlKey || e.metaKey)) return
      if (e.key.toLowerCase() === 'g') {
        e.preventDefault()
        // Not while a field has the focus, whose change is not saved yet.
        if (!target.closest('input, textarea, select, dialog') && !e.repeat) void (e.shiftKey ? ungroup : group)()
        return
      }
      if (e.key.toLowerCase() === 'd') {
        e.preventDefault()
        if (!target.closest('input, textarea, select, dialog') && !e.repeat) paste()
        return
      }
      if (e.key.toLowerCase() !== 'z') return
      e.preventDefault()
      // That was for the name being typed, not for what the agent draws. After a field in the panel went away it still works.
      if (interrupted.current) return
      void run(e.shiftKey ? redo() : undo())
    }
    const lift = (e: KeyboardEvent) => { if (e.code === 'Space') view.current?.hand(false) }, away = () => view.current?.hand(false)
    addEventListener('keydown', key)
    addEventListener('keyup', lift)
    addEventListener('blur', away)
    return () => { removeEventListener('keydown', key); removeEventListener('keyup', lift); removeEventListener('blur', away) }
  }, [run, remove, nudge, paste, group, ungroup, selection, setSelection, tree, tool, choose, measure])

  return (
    <div className="app">
      <header>
        <button onClick={() => run(closeDesign())}>All designs</button>
        <strong>{name}</strong>
        <button onClick={() => run(undo())}>Undo</button>
        <button onClick={() => run(redo())}>Redo</button>
        <Menu label="Zoom" button={<span ref={percent} />}>
          {ZOOMS.map(([name, to, keys]) => <button key={name} disabled={to === 'selection' && !selection.length} onClick={() => view.current?.zoom(to)}><span>{name}</span><small>{keys}</small></button>)}
          <button onClick={measure}><span>{rulers ? 'Hide rulers' : 'Show rulers'}</span><small>Shift R</small></button>
        </Menu>
      </header>
      <div className="left">
        <Pages tree={settled} run={run} save={save} fail={fail} tabbing={tabbing} />
        <Layers tree={settled} selection={selection} picked={picked} select={list} change={change} fail={fail} point={point} />
      </div>
      <Canvas key={tree.page} ref={view} spots={spots.current} tree={tree} preview={preview} trial={trial} setPreview={setPreview} change={change} changeAll={changeAll} reorder={reorder} drop={drop} fail={fail} lost={lost}
        selection={selection} painted={aimed} select={setSelection} pick={pick} writing={writing} rulers={rulers} percent={percent}
        create={create} tool={tool} look={pen && looks[pen]} done={() => setTool('select')}>
        <Toolbar tool={tool} choose={choose} ready={(size) => void ready(size)} again={again} />
        <input ref={chooser} type="file" hidden multiple accept={PHOTOS} aria-label="Choose images"
          // Emptied, so that the same file can be chosen again.
          onChange={(e) => { const files = [...e.currentTarget.files ?? []]; e.currentTarget.value = ''; if (files.length) addPhotos(files) }} />
      </Canvas>
      <Panel tree={settled} selection={selection} change={change} setPreview={setPreview} setPainted={setPainted} mark={mark} writing={writing} save={save} fail={fail} run={run} room={room} group={group} ungroup={ungroup} pen={pen} look={pen && looks[pen]} setLook={setLook} scale={tool === 'scale' ? scale : null} tracing={tool === 'around'} trace={trace} />
    </div>
  )
}
