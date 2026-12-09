// Development: the host (from source, restarted on change) plus Vite's dev server for the client.
// Open http://localhost:5173/?token=dev. The vault defaults to ./dev-vault; pass another with TOPOS_VAULT.
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const vault = resolve(process.env.TOPOS_VAULT ?? 'dev-vault')
mkdirSync(vault, { recursive: true })

const run = (command, args) => {
  const child = spawn(command, args, { stdio: 'inherit', shell: process.platform === 'win32' })
  child.on('exit', (code) => process.exit(code ?? 0))
  return child
}

const children = [
  run('pnpm', ['exec', 'tsx', 'watch', 'apps/server/src/main.ts', '--vault', vault, '--port', '3080', '--token', 'dev']),
  run('pnpm', ['--filter', '@topos/client', 'dev']),
]
console.log(`\nTopos dev: http://localhost:5173/?token=dev  (vault: ${vault})\n`)
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => children.forEach((c) => c.kill(signal)))
