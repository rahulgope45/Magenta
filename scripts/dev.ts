// Starts the document server and the canvas together, and stops both together.
import { spawn } from 'node:child_process'

const children = [
  spawn(process.execPath, ['--watch', 'src/server/index.ts'], { stdio: 'inherit' }),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { stdio: 'inherit' }),
]
const stop = () => children.forEach((c) => c.kill())
for (const c of children) c.on('exit', (code) => { stop(); process.exitCode ||= code ?? 0 })
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
