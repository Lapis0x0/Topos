#!/usr/bin/env node
/**
 * Stand between Topos and a CLI, and write down what they say: one line of
 * JSON per message, `{ at, from: 'app' | 'cli', message }`. `replay.mjs` plays
 * such a recording back.
 *
 * Make an executable that runs it, and give that as the CLI's path in the
 * chat's settings:
 *
 *   #!/bin/sh
 *   exec node <repo>/e2e/cli/record.mjs <recording.jsonl> <the real program> "$@"
 */
import { spawn } from 'node:child_process'
import { createWriteStream } from 'node:fs'

const [file, program, ...args] = process.argv.slice(2)
const child = spawn(program, args, { stdio: ['pipe', 'pipe', 'inherit'] })
const talks = args.some((arg) => /^(app-server|acp|--input-format|--mode|rpc)/.test(arg))
const out = talks ? createWriteStream(file, { flags: 'a' }) : null
const started = Date.now()

/** Pass on what comes, and write down each whole line of it. */
function tap(from, source, target) {
  let rest = ''
  source.on('data', (chunk) => {
    target.write(chunk)
    const lines = (rest + chunk).split('\n')
    rest = lines.pop()
    for (const line of lines) {
      if (line.trim()) out?.write(`${JSON.stringify({ at: Date.now() - started, from, message: JSON.parse(line) })}\n`)
    }
  })
  source.on('end', () => target.end())
}
tap('app', process.stdin, child.stdin)
tap('cli', child.stdout, process.stdout)
child.on('exit', (code, signal) => process.exit(signal ? 1 : code))
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => child.kill(signal))
