import { readFile, readdir, stat, writeFile, mkdir } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import { runInNewContext } from 'node:vm'
import type { AgentToolResult } from '@earendil-works/pi-agent-core'
import type { FileSystem } from '@topos/core/host'
import { buildFileChangeRowsFromTexts } from '../../../core/tools/file-change-rows.ts'
import { globToRegExp } from './glob.ts'
import { resolveTarget, type Target } from './paths.ts'
import { type CallScope, type ToolDetails, type ToposTool, textResult } from './tool.ts'

const MAX_LINES = 2000
const MAX_BYTES = 50 * 1024
const MAX_LINE = 500
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
/** A text file larger than this is not searched. */
const MAX_SEARCHED_BYTES = 5 * 1024 * 1024
const SEARCH_TIMEOUT_MS = 2000

const IMAGES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }

/** Files that are written by tools of their own, as text edits would break them. */
const STRUCTURED: Record<string, { read: string; edit: string; create: string }> = {
  yoloboard: { read: 'read_board', edit: 'edit_board', create: 'create_board' },
}

/** A plugin that is off has taken its tools along. */
const WITHOUT = 'Without such a tool, whiteboards are switched off: say so, and that the settings switch them on under Plugins.'

const extensionOf = (path: string) => /\.([^./\\]+)$/.exec(path)?.[1]?.toLowerCase() ?? ''

export interface FileToolsHost {
  fs: FileSystem
  /** The vault's folder, absolute. */
  vault: string
}

/** pi's tools for files: the same names and parameters, writing the vault's files through `ctx.fs`. */
export function fileTools({ fs, vault }: FileToolsHost): ToposTool[] {
  const look = (path: unknown) => resolveTarget(vault, path)
  const show = ({ vaultPath, absolute }: Target) => vaultPath || absolute

  const scope = async (what: string, path: unknown): Promise<CallScope> =>
    (await look(path)).vaultPath === null ? { grant: `${what} outside the vault`, outside: true } : { grant: what }

  async function readText(target: Target): Promise<string | null> {
    try {
      return decode(await readFile(target.absolute), show(target))
    } catch (error) {
      if (isMissing(error)) return null
      throw error
    }
  }

  async function write(target: Target, before: string | null, after: string): Promise<AgentToolResult<ToolDetails>> {
    const bytes = new TextEncoder().encode(after)
    if (target.vaultPath !== null) await fs.write(target.vaultPath, bytes)
    else {
      await mkdir(dirname(target.absolute), { recursive: true })
      await writeFile(target.absolute, bytes)
    }
    const path = show(target)
    return textResult(before === null ? `Created ${path}.` : `Changed ${path}.`, {
      edits: [{ path, beforeContent: before, afterContent: after }],
    })
  }

  /** The text an `edit` or `write` call would leave, and what is there now. */
  async function outcome(name: 'edit' | 'write', input: Record<string, unknown>) {
    const target = await look(input.path)
    refuseStructured(show(target))
    const before = await readText(target)
    if (name === 'write') {
      if (typeof input.content !== 'string') throw new Error('"content" is required.')
      return { target, before, after: input.content }
    }
    if (before === null) throw new Error(`There is no file at ${show(target)}.`)
    return { target, before, after: applyEdits(before, input.edits, show(target)) }
  }

  const change = (name: 'edit' | 'write'): Pick<ToposTool, 'scope' | 'preview' | 'run'> => ({
    scope: ({ path }) => scope('edit', path),
    async preview(input) {
      const { target, before, after } = await outcome(name, input)
      return buildFileChangeRowsFromTexts(show(target), before ?? '', after)
    },
    async run(input) {
      const { target, before, after } = await outcome(name, input)
      if (before === after) throw new Error(`${show(target)} says that already; nothing was changed.`)
      return write(target, before, after)
    },
  })

  /** Every file under the folder (or the file itself), hidden ones and linked ones left out. */
  async function filesUnder(target: Target, signal: AbortSignal): Promise<string[]> {
    const info = await stat(target.absolute).catch(() => null)
    if (!info) throw new Error(`There is nothing at ${show(target)}.`)
    if (info.isFile()) return [target.absolute]
    const found: string[] = []
    const walk = async (folder: string): Promise<void> => {
      signal.throwIfAborted()
      for (const item of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
        if (item.name.startsWith('.') || item.name === 'node_modules') continue
        const path = join(folder, item.name)
        if (item.isDirectory()) await walk(path)
        else if (item.isFile()) found.push(path)
      }
    }
    await walk(target.absolute)
    return found.sort()
  }

  const within = (folder: string, path: string) => relative(folder, path).split(sep).join('/')
  /** A file found under the target, named as the model names files. */
  const named = ({ vaultPath, absolute }: Target, path: string) =>
    vaultPath === null ? path : [vaultPath, within(absolute, path)].filter(Boolean).join('/')

  return [
    {
      name: 'read',
      description: `Read the contents of a file. Supports text files and images (jpg, png, gif, webp). Paths are relative to the vault, or absolute. Output is truncated to ${MAX_LINES} lines or ${MAX_BYTES / 1024}KB; continue with offset.`,
      parameters: object(
        {
          path: { type: 'string', description: 'Path to the file' },
          offset: { type: 'number', description: 'Line number to start reading from (1-indexed)' },
          limit: { type: 'number', description: 'Maximum number of lines to read' },
        },
        ['path'],
      ),
      onlyLooks: true,
      scope: ({ path }) => scope('read', path),
      async run({ path, offset, limit }) {
        const target = await look(path)
        const structured = STRUCTURED[extensionOf(target.absolute)]
        if (structured) throw new Error(`${show(target)} is a whiteboard. Read it with ${structured.read}. ${WITHOUT}`)
        const mimeType = IMAGES[extensionOf(target.absolute)]
        if (mimeType) {
          const data = await readFile(target.absolute)
          if (data.byteLength > MAX_IMAGE_BYTES) throw new Error(`${show(target)} is too large an image to look at.`)
          return {
            content: [
              { type: 'text', text: `The image ${show(target)}:` },
              { type: 'image', data: data.toString('base64'), mimeType },
            ],
            details: {},
          }
        }
        const text = await readText(target)
        if (text === null) throw new Error(`There is no file at ${show(target)}.`)
        return textResult(page(text, Number(offset) || 1, Number(limit) || MAX_LINES))
      },
    },
    {
      name: 'ls',
      description: "List a folder, sorted by name, with '/' after folders. Includes hidden files. The vault's root when path is left out.",
      parameters: object({ path: { type: 'string', description: 'Folder to list' } }, []),
      onlyLooks: true,
      scope: ({ path }) => scope('read', path ?? '.'),
      async run({ path }) {
        const target = await look(path ?? '.')
        const items = await readdir(target.absolute, { withFileTypes: true })
        const names = items.map((item) => (item.isDirectory() ? `${item.name}/` : item.name)).sort((a, b) => a.localeCompare(b))
        return textResult(names.length ? clip(names) : '(empty)')
      },
    },
    {
      name: 'find',
      description:
        "Find files by glob pattern, e.g. '*.md' (at any depth) or 'Projects/**/*.md'. Answers with paths. Hidden files are left out.",
      parameters: object(
        {
          pattern: { type: 'string', description: 'Glob pattern relative to the searched folder' },
          path: { type: 'string', description: "Folder to search in (default: the vault's root)" },
          limit: { type: 'number', description: 'Maximum number of results (default: 1000)' },
        },
        ['pattern'],
      ),
      onlyLooks: true,
      scope: ({ path }) => scope('read', path ?? '.'),
      async run({ pattern, path, limit }, signal) {
        const target = await look(path ?? '.')
        const matches = globToRegExp(String(pattern))
        const files = (await filesUnder(target, signal)).filter((file) => matches.test(within(target.absolute, file)))
        if (files.length === 0) return textResult('No files match.')
        return textResult(
          clip(
            files.slice(0, Number(limit) || 1000).map((file) => named(target, file)),
            files.length,
          ),
        )
      },
    },
    {
      name: 'grep',
      description: `Search the contents of files for a pattern. Answers with matching lines as path:line: text. Hidden files are left out; long lines are cut to ${MAX_LINE} characters.`,
      parameters: object(
        {
          pattern: { type: 'string', description: 'Regular expression (JavaScript), or plain text with literal' },
          path: { type: 'string', description: "Folder or file to search (default: the vault's root)" },
          glob: { type: 'string', description: "Only files matching this glob, e.g. '*.md'" },
          ignoreCase: { type: 'boolean', description: 'Case-insensitive search (default: false)' },
          literal: { type: 'boolean', description: 'Take the pattern as plain text (default: false)' },
          context: { type: 'number', description: 'Lines to show around each match (default: 0)' },
          limit: { type: 'number', description: 'Maximum number of matches (default: 100)' },
        },
        ['pattern'],
      ),
      onlyLooks: true,
      scope: ({ path }) => scope('read', path ?? '.'),
      async run({ pattern, path, glob, ignoreCase, literal, context, limit }, signal) {
        const target = await look(path ?? '.')
        const source = literal ? String(pattern).replace(/[\\^$.*+?()[\]{}|]/g, '\\$&') : String(pattern)
        new RegExp(source) // says what is wrong with it
        const wanted = typeof glob === 'string' ? globToRegExp(glob) : null
        const most = Number(limit) || 100
        const around = Math.min(Number(context) || 0, 20)
        const answer: string[] = []
        let count = 0
        for (const file of await filesUnder(target, signal)) {
          if (wanted && !wanted.test(within(target.absolute, file))) continue
          if ((await stat(file)).size > MAX_SEARCHED_BYTES) continue
          const bytes = await readFile(file)
          if (bytes.includes(0)) continue
          const lines = bytes.toString('utf8').split(/\r?\n/)
          const hits = matchingLines(lines, source, ignoreCase ? 'i' : '')
          for (const hit of hits) {
            if (count++ >= most) break
            if (around > 0 && answer.length > 0) answer.push('--')
            for (let n = Math.max(0, hit - around); n <= Math.min(lines.length - 1, hit + around); n++) {
              answer.push(`${named(target, file)}:${n + 1}${n === hit ? ':' : '-'} ${cut(lines[n]!)}`)
            }
          }
          if (count > most) break
        }
        if (answer.length === 0) return textResult('No matches.')
        return textResult(clip(answer) + (count > most ? `\n[More than ${most} matches. Narrow the search.]` : ''))
      },
    },
    {
      name: 'write',
      description:
        'Write a whole file: creates it, with its folders, or replaces what is in it. To change part of a file use edit. Whiteboards (.yoloboard) have tools of their own.',
      parameters: object({ path: { type: 'string', description: 'Path to the file' }, content: { type: 'string' } }, ['path', 'content']),
      ...change('write'),
    },
    {
      name: 'edit',
      description:
        'Change parts of a file by exact text replacement. Every edits[].oldText must be in the file exactly once and is matched against the file as it is now; merge changes that touch the same lines into one.',
      parameters: object(
        {
          path: { type: 'string', description: 'Path to the file' },
          edits: {
            type: 'array',
            minItems: 1,
            items: object({ oldText: { type: 'string' }, newText: { type: 'string' } }, ['oldText', 'newText']),
          },
        },
        ['path', 'edits'],
      ),
      ...change('edit'),
    },
  ]
}

const object = (properties: Record<string, object>, required: string[]) => ({ type: 'object', properties, required })

const isMissing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT'

function refuseStructured(path: string): void {
  const own = STRUCTURED[extensionOf(path)]
  if (own)
    throw new Error(
      `${path} is a whiteboard, and changing it as text would break it. Change it with ${own.edit}, or make a new one with ${own.create}. ${WITHOUT}`,
    )
}

/** The bytes as text that turns back into the same bytes. */
function decode(bytes: Uint8Array, path: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    throw new Error(`${path} is not a text file.`)
  }
}

const cut = (line: string) => (line.length > MAX_LINE ? `${line.slice(0, MAX_LINE)}…` : line)

/** As many lines as fit, and how many there are when they do not. */
function clip(lines: string[], total = lines.length): string {
  let size = 0
  let end = 0
  while (end < lines.length && end < MAX_LINES && (size += Buffer.byteLength(lines[end]!) + 1) <= MAX_BYTES) end++
  return lines.slice(0, end).join('\n') + (end < total ? `\n[${end} of ${total} shown]` : '')
}

function page(text: string, offset: number, limit: number): string {
  if (text === '') return '(empty file)'
  const lines = text.split(/\r?\n/)
  const start = Math.max(1, Math.floor(offset))
  if (start > lines.length) throw new Error(`The file has ${lines.length} lines; there is no line ${start}.`)
  let size = 0
  let end = start - 1
  while (end < lines.length && end < start - 1 + Math.min(limit, MAX_LINES)) {
    size += Buffer.byteLength(lines[end]!) + 1
    if (size > MAX_BYTES) break
    end++
  }
  // one line longer than everything that fits
  if (end === start - 1)
    return `${Buffer.from(lines[end]!).subarray(0, MAX_BYTES).toString()}\n[Line ${start} is cut at ${MAX_BYTES / 1024}KB.]`
  const shown = lines.slice(start - 1, end).join('\n')
  return end < lines.length ? `${shown}\n[Lines ${start}-${end} of ${lines.length}. Continue with offset=${end + 1}.]` : shown
}

/** A pattern can take forever on the wrong line, and would take the whole host with it: the time it gets is limited. */
function matchingLines(lines: string[], source: string, flags: string): number[] {
  try {
    return runInNewContext(
      'const r = new RegExp(source, flags); const hits = []; for (let i = 0; i < lines.length; i++) if (r.test(lines[i])) hits.push(i); hits',
      { lines, source, flags },
      { timeout: SEARCH_TIMEOUT_MS },
    ) as number[]
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ERR_SCRIPT_EXECUTION_TIMEOUT')
      throw new Error('The pattern takes too long to match. Use a simpler one.', { cause: error })
    throw error
  }
}

/** Typographic variants models write in place of each other, one character for one, so that positions stay the same. */
const fold = (text: string) =>
  text
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .replace(/[‐‑‒–—―−]/g, '-')
    .replace(/[\u00a0\u2002-\u200a\u202f\u205f\u3000]/g, ' ')

/** Everything outside the replaced texts stays as it was, line ends included. */
export function applyEdits(text: string, edits: unknown, path: string): string {
  if (!Array.isArray(edits) || edits.length === 0) throw new Error('"edits" needs at least one replacement.')
  const found = edits.map((edit: { oldText?: unknown; newText?: unknown }, index) => {
    const { oldText, newText } = edit ?? {}
    if (typeof oldText !== 'string' || typeof newText !== 'string') throw new Error(`edits[${index}] needs oldText and newText.`)
    if (oldText === '') throw new Error(`edits[${index}].oldText is empty.`)
    return { index, ...locate(text, oldText, newText, `edits[${index}].oldText`, path) }
  })
  found.sort((a, b) => a.start - b.start)
  let result = ''
  let position = 0
  for (const { index, start, end, replacement } of found) {
    if (start < position) throw new Error(`edits[${index}] overlaps another edit. Merge them into one.`)
    result += text.slice(position, start) + replacement
    position = end
  }
  return result + text.slice(position)
}

function locate(text: string, oldText: string, newText: string, what: string, path: string) {
  const unix = (value: string) => value.replace(/\r\n/g, '\n')
  const dos = (value: string) => unix(value).replace(/\n/g, '\r\n')
  const ends = text.includes('\r\n') ? [dos, unix] : [unix]
  for (const same of [(value: string) => value, fold]) {
    for (const withEnds of ends) {
      const wanted = same(withEnds(oldText))
      const within = same(text)
      const start = within.indexOf(wanted)
      if (start < 0) continue
      if (within.indexOf(wanted, start + 1) >= 0)
        throw new Error(`${what} is in ${path} more than once. Add the lines around it to say which one.`)
      return { start, end: start + wanted.length, replacement: withEnds(newText) }
    }
  }
  throw new Error(`${what} is not in ${path}. It has to match exactly, whitespace included; read the file again.`)
}
