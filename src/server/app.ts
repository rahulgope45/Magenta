import { createServer, type IncomingMessage } from 'node:http'
import { WebSocketServer } from 'ws'
import { z } from 'zod'
import { API_PORT, WEB_PORT } from '../core/config.ts'
import { Ops } from '../core/ops.ts'
import type { Store } from './store.ts'

const MAX_BODY = 5_000_000
const hosts = (ports: number[]) => ports.flatMap((p) => [`127.0.0.1:${p}`, `localhost:${p}`])

/** Local only. Blocks other websites open in the browser from reading or changing designs. */
function trusted(req: IncomingMessage, port: number) {
  const allowed = hosts([port, API_PORT, WEB_PORT])
  const { host, origin } = req.headers
  return allowed.includes(host ?? '') && (!origin || allowed.some((h) => origin === `http://${h}`))
}

async function body(req: IncomingMessage) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new Error('Send application/json')
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    if ((size += chunk.length) > MAX_BODY) throw new Error('Request is too large')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export function createApp(store: Store) {
  const port = () => (server.address() as { port: number }).port
  const server = createServer(async (req, res) => {
    const send = (status: number, data: unknown) =>
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data))
    if (!trusted(req, port())) return send(403, { error: 'Forbidden' })
    try {
      switch (`${req.method} ${req.url}`) {
        case 'GET /api/doc': return send(200, store.doc)
        case 'POST /api/ops': {
          const { ops } = z.strictObject({ ops: Ops }).parse(await body(req))
          store.apply(ops)
          return send(200, { applied: ops.length })
        }
        case 'POST /api/undo': await body(req); return send(200, { changed: store.undo() })
        case 'POST /api/redo': await body(req); return send(200, { changed: store.redo() })
        default: return send(404, { error: 'Not found' })
      }
    } catch (e) {
      send(400, { error: e instanceof z.ZodError ? z.prettifyError(e) : (e as Error).message })
    }
  })

  const sockets = new WebSocketServer({ server, path: '/ws', verifyClient: ({ req }: { req: IncomingMessage }) => trusted(req, port()) })
  sockets.on('error', () => {}) // the HTTP server reports the same error
  sockets.on('connection', (socket) => socket.send(JSON.stringify(store.doc)))
  store.onChange((doc) => { for (const s of sockets.clients) s.send(JSON.stringify(doc)) })
  return server
}
