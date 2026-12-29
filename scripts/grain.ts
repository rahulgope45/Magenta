// Makes src/web/grain.png, the film grain that Magenta repeats over a layer. Run it by hand: node scripts/grain.ts
import { writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import { TILE } from '../src/web/grain.ts'

/** Numbers from 0 to 1 that are the same every time (mulberry32). */
let seed = 0x6d61
function random(): number {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
}

/** How far a grain is from none, for most of them. */
const SPREAD = 0.5
/** Sixteen steps look the same as all 256, and make a file half as large. */
const STEP = 17

// Black or white, and more or less see-through, so that it needs no blending to darken and lighten what is under it.
const rows = Buffer.alloc((1 + 2 * TILE) * TILE)
for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
  const bell = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random()), at = y * (1 + 2 * TILE) + 1 + 2 * x
  rows[at] = bell < 0 ? 0 : 255
  rows[at + 1] = Math.min(255, Math.round(Math.abs(bell) * SPREAD * 255 / STEP) * STEP)
}

function chunk(kind: string, data: Buffer): Buffer {
  const named = Buffer.concat([Buffer.from(kind), data]), length = Buffer.alloc(4), sum = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  sum.writeUInt32BE(crc32(named))
  return Buffer.concat([length, named, sum])
}
const head = Buffer.alloc(13)
head.writeUInt32BE(TILE, 0)
head.writeUInt32BE(TILE, 4)
// 8 bits for the gray and as many for the opacity.
head.set([8, 4], 8)
const file = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
writeFileSync(new URL('../src/web/grain.png', import.meta.url), file)
console.log(`${file.length} bytes`)
