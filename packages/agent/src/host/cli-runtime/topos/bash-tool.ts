import { spawn } from 'node:child_process'
import { loadLoginShellEnvironment } from '../login-shell-env.ts'
import { type ToposTool, textResult } from './tool.ts'

const MAX_OUTPUT = 50 * 1024
/** A command left running would hold the conversation forever. */
const DEFAULT_TIMEOUT_S = 120

/** Runs a command in the vault's folder, with the environment of the person's own shell. */
export function bashTool(vault: string): ToposTool {
  const windows = process.platform === 'win32'
  let environment: Promise<Record<string, string | undefined>> | null = null
  return {
    name: 'bash',
    description: `Run a ${windows ? 'PowerShell' : 'shell'} command in the vault's folder. Answers with stdout and stderr, the last ${MAX_OUTPUT / 1024}KB of it. Use read, edit and write for files rather than commands.`,
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'The command to run' },
        timeout: { type: 'number', description: `Seconds before it is stopped (default: ${DEFAULT_TIMEOUT_S})` },
      },
      required: ['command'],
    },
    async run({ command, timeout }, signal) {
      const env = await (environment ??= loadLoginShellEnvironment())
      signal.throwIfAborted()
      const seconds = Number(timeout) > 0 ? Number(timeout) : DEFAULT_TIMEOUT_S
      const child = windows
        ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', String(command)], { cwd: vault, env, windowsHide: true })
        : // a group of its own, so that what it starts ends with it
          spawn('/bin/sh', ['-c', String(command)], { cwd: vault, env, detached: true })
      child.stdin.end()
      const kill = () => {
        if (child.pid === undefined || child.exitCode !== null) return
        if (windows) spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true })
        else
          try {
            process.kill(-child.pid, 'SIGKILL')
          } catch {
            // it ended meanwhile
          }
      }
      let output = Buffer.alloc(0)
      let dropped = false
      const collect = (chunk: Buffer) => {
        output = Buffer.concat([output, chunk])
        if (output.length > MAX_OUTPUT * 2) {
          output = output.subarray(-MAX_OUTPUT)
          dropped = true
        }
      }
      child.stdout.on('data', collect)
      child.stderr.on('data', collect)
      let timedOut = false
      const timer = setTimeout(() => {
        timedOut = true
        kill()
      }, seconds * 1000)
      signal.addEventListener('abort', kill, { once: true })
      try {
        const code = await new Promise<number | null>((done, fail) => {
          child.once('error', fail)
          child.once('close', done)
        })
        dropped ||= output.length > MAX_OUTPUT
        const text = (dropped ? '[Only the end is shown]\n' : '') + output.subarray(-MAX_OUTPUT).toString('utf8').trimEnd()
        if (signal.aborted) throw new Error(`${text}\n[Stopped by the user]`.trim())
        if (timedOut) throw new Error(`${text}\n[Stopped after ${seconds} seconds]`.trim())
        if (code !== 0) throw new Error(`${text}\n[Exit code ${code}]`.trim())
        return textResult(text || '(no output)')
      } finally {
        clearTimeout(timer)
        signal.removeEventListener('abort', kill)
      }
    },
  }
}
