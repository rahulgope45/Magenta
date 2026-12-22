import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { applyOps, checkTokens, type Op } from '../core/ops.ts'
import { Doc, emptyDoc } from '../core/schema.ts'

const HISTORY = 200

/** Owns the open document: applies changes, keeps undo history, saves after every change. */
export class Store {
  doc: Doc
  #file: string
  #past: Doc[] = []
  #future: Doc[] = []
  #listeners = new Set<(doc: Doc) => void>()

  constructor(file: string) {
    this.#file = file
    // A damaged file throws here, so it is never overwritten with an empty one.
    this.doc = existsSync(file) ? Doc.parse(JSON.parse(readFileSync(file, 'utf8'))) : emptyDoc()
    checkTokens(this.doc)
  }

  onChange(fn: (doc: Doc) => void) { this.#listeners.add(fn) }

  apply(ops: Op[]) {
    const next = applyOps(this.doc, ops), previous = this.doc
    this.#commit(next)
    this.#past = [...this.#past, previous].slice(-HISTORY)
    this.#future = []
  }
  undo() { return this.#step(this.#past, this.#future) }
  redo() { return this.#step(this.#future, this.#past) }

  #step(from: Doc[], to: Doc[]) {
    const next = from.at(-1), previous = this.doc
    if (!next) return false
    this.#commit(next)
    from.pop()
    to.push(previous)
    return true
  }
  #commit(next: Doc) {
    mkdirSync(dirname(this.#file), { recursive: true })
    const temp = `${this.#file}.tmp`
    writeFileSync(temp, JSON.stringify(next, null, 2) + '\n')
    renameSync(temp, this.#file)
    this.doc = next
    for (const fn of this.#listeners) fn(next)
  }
}
