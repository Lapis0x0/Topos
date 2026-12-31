import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Pi and omp take no MCP servers, only extensions. This one offers what the
 * app's MCP server has as tools of its own. It is plain JavaScript and leans
 * on nothing but `fetch`, for it runs inside their process.
 */
const EXTENSION = `
const { url, headers } = JSON.parse(process.env.TOPOS_TOOLS)
let id = 0
async function request(method, params, signal) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
    signal,
  })
  const { result, error } = await response.json()
  if (error) throw new Error(error.message)
  return result
}

export default async function (pi) {
  const { tools } = await request('tools/list', {})
  for (const { name, description, inputSchema } of tools) {
    pi.registerTool({
      name,
      label: name,
      description,
      parameters: inputSchema,
      async execute(_id, params, signal) {
        const { content, isError } = await request('tools/call', { name, arguments: params }, signal)
        if (isError) throw new Error(content.map((part) => part.text).join('\\n'))
        return { content, details: {} }
      },
    })
  }
}
`

let written: Promise<string> | null = null

/** The extension's file, written once by each run of the app. */
export function piToolExtension(): Promise<string> {
  return (written ??= (async () => {
    // a folder nobody else can have put something into: this file runs in the CLI
    const path = join(await mkdtemp(join(tmpdir(), 'topos-')), 'tools.js')
    await writeFile(path, EXTENSION)
    return path
  })())
}
