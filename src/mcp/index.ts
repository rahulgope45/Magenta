// The agent's way in. Holds no state: every call goes to the running document server.
import { McpServer } from '@modelcontextprotocol/server'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { z } from 'zod'
import { API_PORT } from '../core/config.ts'
import { Ops } from '../core/ops.ts'

async function call(path: string, data?: unknown) {
  const reply = (text: string, isError = false) => ({ content: [{ type: 'text' as const, text }], isError })
  let res: Response
  try {
    res = await fetch(`http://127.0.0.1:${API_PORT}/api/${path}`, data === undefined ? {} : {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })
  } catch {
    return reply('Magenta is not running. Start it with "npm run dev" in the magenta folder.', true)
  }
  const json = (await res.json()) as { error?: string }
  return res.ok ? reply(JSON.stringify(json)) : reply(json.error ?? `Failed with ${res.status}`, true)
}

const server = new McpServer({ name: 'magenta', version: '0.0.0' })
server.registerTool('read_document', {
  description: 'Read the open design: tokens, top-level node ids (roots) and every node by id.',
  inputSchema: z.strictObject({}),
}, () => call('doc'))
server.registerTool('edit_document', {
  description: 'Change the open design with a list of operations, applied in order, all or nothing, as one undo step. Prefer one large batch. Define tokens first and refer to them as $name.',
  inputSchema: z.strictObject({ ops: Ops }),
}, ({ ops }) => call('ops', { ops }))
server.registerTool('undo', {
  description: 'Undo the latest change to the design, whoever made it.',
  inputSchema: z.strictObject({}),
}, () => call('undo', {}))
await server.connect(new StdioServerTransport())
