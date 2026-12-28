// The licenses of what others wrote and the programs contain. They ask to be told of wherever the programs go.
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

type Part = { name: string, version: string, license: string, texts: string[] }
type Crate = { id: string, name: string, version: string, license: string | null, manifest_path: string }
type Dependency = { id: string, deps: { pkg: string, dep_kinds: { kind: string | null }[] }[] }

/** The ids of all that is in these programs, without what only builds or tests them. */
export function shipped(nodes: Dependency[], programs: string[]): Set<string> {
  const all = new Map(nodes.map((node) => [node.id, node])), found = new Set<string>(), todo = [...programs]
  for (let id = todo.pop(); id !== undefined; id = todo.pop()) {
    if (found.has(id)) continue
    found.add(id)
    for (const { pkg, dep_kinds } of all.get(id)!.deps) if (dep_kinds.some(({ kind }) => kind === null)) todo.push(pkg)
  }
  return found
}

const textsIn = (folder: string) => readdirSync(folder, { withFileTypes: true })
  .filter((one) => one.isFile() && /^(licen[cs]e|copying|copyright|notice|unlicense)/i.test(one.name))
  .map(({ name }) => readFileSync(join(folder, name), 'utf8'))

function crates(root: string): Part[] {
  const args = ['metadata', '--format-version', '1', '--locked', '--filter-platform', 'x86_64-unknown-linux-gnu', '--features', 'magenta/custom-protocol']
  const { packages, resolve, workspace_members: own } = JSON.parse(execFileSync('cargo', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 })) as { packages: Crate[], resolve: { nodes: Dependency[] }, workspace_members: string[] }
  const all = shipped(resolve.nodes, own)
  return packages.filter(({ id }) => all.has(id) && !own.includes(id)).map(({ name, version, license, manifest_path }) => ({ name, version, license: license ?? 'see below', texts: textsIn(dirname(manifest_path)) }))
}

/** React, Tauri's part for the window, and the fonts. */
function modules(root: string): Part[] {
  const { packages } = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')) as { packages: Record<string, { version: string, license?: string, dev?: boolean, optional?: boolean }> }
  return Object.entries(packages).filter(([path, { dev, optional }]) => path && !dev && !optional).map(([path, { version, license }]) => ({ name: path.replace(/^.*node_modules\//, ''), version, license: license ?? 'see below', texts: textsIn(join(root, path)) }))
}

/** One text of them all. Many have the same license word for word, which is there once. */
export function notices(parts: Part[]): string {
  const line = ({ name, version, license }: Part) => `${name} ${version} (${license})`, sorted = parts.toSorted((a, b) => a.name.localeCompare(b.name, 'en'))
  const same = new Map<string, Set<string>>()
  for (const part of sorted) for (const text of part.texts) {
    const own = text.replaceAll('\r\n', '\n').trim()
    same.set(own, (same.get(own) ?? new Set()).add(line(part)))
  }
  const silent = sorted.filter(({ texts }) => !texts.length).map(line)
  const rule = `\n\n${'-'.repeat(80)}\n\n`
  return `${[
    'Magenta contains the work of others, under the licenses below. Their source is at https://crates.io/crates/NAME, or at\nhttps://www.npmjs.com/package/NAME for react, scheduler and all names that begin with @.',
    ...(silent.length ? [`These name their license but bring no text of it:\n\n${silent.join('\n')}`] : []),
    ...[...same].map(([text, names]) => `${[...names].join('\n')}\n\n${text}`),
  ].join(rule)}\n`
}

export const thirdParty = (root: string) => notices([...crates(root), ...modules(root)])
