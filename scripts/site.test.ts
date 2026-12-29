import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const page = readFileSync('site/index.html', 'utf8')

test('the landing page has every file that it uses, and loads none from elsewhere', () => {
  const used = [...page.matchAll(/(?:src|poster)="([^"]+)"|<link[^>]* href="([^"]+)"|url\(([^)]+)\)/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? '')
  const shared = page.match(/og:image" content="https:\/\/rahulgope45\.github\.io\/Magenta\/([^"]+)"/)?.[1]
  assert.ok(used.length > 8 && shared)
  for (const file of [...used, shared]) assert.ok(existsSync(`site/${file}`), `site/${file} is missing`)
})

test('the landing page connects Claude Code with the command of the README', () => {
  const command = page.match(/<pre[^>]*>([^<]+)<\/pre>/)?.[1]?.replace(/\\\n\s*/g, '')
  assert.ok(command && readFileSync('README.md', 'utf8').includes(command + '\n'), 'the two commands differ')
})
