// Runs the app with live reload: changes to the interface show at once, changes to Rust need a restart.
import { spawn } from 'node:child_process'
import { createServer } from 'vite'

// The app shows an error page if it starts first.
const server = await createServer()
await server.listen()
const app = spawn('cargo', ['run', '-p', 'magenta'], { stdio: 'inherit' })
const stop = () => { app.kill() }
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
app.on('error', async (error) => { console.error(`Could not start cargo: ${error.message}`); await server.close(); process.exitCode = 1 })
app.on('exit', async (code) => { await server.close(); process.exitCode ||= code ?? 0 })
