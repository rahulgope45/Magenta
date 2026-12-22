// Runs the app with live reload: changes to the interface show at once, changes to Rust need a restart.
import { spawn } from 'node:child_process'
import { createServer } from 'vite'

// The app shows an error page if it starts first.
const server = await createServer()
await server.listen()
// Together with the program for agents, so that both speak the same version. `exec` lets a signal reach the app itself.
const app = spawn('sh', ['-c', 'cargo build -p magenta -p magenta-agent && exec target/debug/magenta'], { stdio: 'inherit' })
const stop = () => { app.kill() }
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
app.on('error', async (error) => { console.error(`Could not start the app: ${error.message}`); await server.close(); process.exitCode = 1 })
app.on('exit', async (code) => { await server.close(); process.exitCode ||= code ?? 0 })
