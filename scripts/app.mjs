// The installed Mac app, for running Topos every day while it is being developed.
//
//   pnpm app:install   make Topos.app in /Applications, then publish a build for it
//   pnpm app:publish   build, and hand the build to the app; a running one changes to it by itself
//
// Topos.app is Electron with Topos's name and icon and a few lines that start
// the current build from ~/Library/Application Support/Topos/builds. So a new
// build needs no new app: only another Electron or icon does. A build is a copy,
// complete without this repository, so what is built here for tests never
// reaches the app. It is signed for this Mac only and cannot be given to others.
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const repo = fileURLToPath(new URL('..', import.meta.url))
const data = join(homedir(), 'Library/Application Support/Topos')
const builds = join(data, 'builds')
const installed = '/Applications/Topos.app'
const BUNDLE_ID = 'app.topos.desktop'
/** Builds kept, besides the one the app was started from (running.json, written by the app): its files stay in use. */
const KEPT = 5

const run = (command, args, options) => execFileSync(command, args, { stdio: ['ignore', 'ignore', 'inherit'], ...options })

async function filesIn(dir) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true })
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
}

/** Names a folder by what is in it. */
async function digest(dir) {
  const hash = createHash('sha256')
  for (const file of await filesIn(dir)) hash.update(`${relative(dir, file)}\0`).update(await readFile(file))
  return hash.digest('hex').slice(0, 16)
}

/** The host starts and serves its page: a build that cannot do that must not reach the app. */
async function tryHost(dir) {
  const vault = await mkdtemp(join(tmpdir(), 'topos-try-'))
  const child = spawn(
    process.execPath,
    [join(dir, 'apps/server/dist/main.mjs'), `--vault=${vault}`, '--port=0', '--token=try', `--static=${join(dir, 'apps/client/dist')}`],
    // away from the repository, where a forgotten dependency would still be found
    { cwd: vault, stdio: ['ignore', 'pipe', 'inherit'] },
  )
  try {
    const url = await new Promise((done, fail) => {
      let output = ''
      child.stdout.on('data', (chunk) => {
        output += chunk
        const found = /http:\S+/.exec(output)
        if (found) done(found[0])
      })
      child.once('exit', (code) => fail(new Error(`the host of this build exited with code ${code}`)))
      setTimeout(() => fail(new Error('the host of this build did not start in time')), 15_000).unref()
    })
    const page = await (await fetch(url)).text()
    if (!page.includes('id="app"')) throw new Error('the host of this build does not serve the page')
  } finally {
    // it writes to the vault until it is gone
    const gone = child.exitCode === null && child.signalCode === null && once(child, 'exit')
    child.kill()
    await gone
    await rm(vault, { recursive: true, force: true })
  }
}

async function publish() {
  run('pnpm', ['build'], { cwd: repo })
  await mkdir(builds, { recursive: true })
  const next = await mkdtemp(join(builds, '.next-'))
  try {
    const part = (path) => join(next, 'apps', path)
    const withoutMaps = { recursive: true, filter: (source) => !source.endsWith('.map') }
    await cp(join(repo, 'apps/client/dist'), part('client/dist'), withoutMaps)
    await cp(join(repo, 'apps/desktop/dist'), part('desktop/dist'), withoutMaps)
    await cp(join(repo, 'apps/desktop/assets'), part('desktop/assets'), { recursive: true })
    // the server's npm dependencies go in too: there is no node_modules next to a build
    await build({
      entryPoints: [join(repo, 'apps/server/dist/main.mjs')],
      outfile: part('server/dist/main.mjs'),
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
      // optional native speed-ups of `ws`, not installed
      external: ['bufferutil', 'utf-8-validate'],
      banner: { js: "import { createRequire as topRequire } from 'node:module'; const require = topRequire(import.meta.url);" },
      logLevel: 'warning',
    })
    const identity = { id: await digest(next), desktop: await digest(part('desktop')) }
    await writeFile(join(next, 'build.json'), JSON.stringify(identity) + '\n')
    const target = join(builds, identity.id)
    if (!existsSync(target)) {
      await tryHost(next)
      await rename(next, target)
    }
    await writeFile(join(builds, '.current'), JSON.stringify(identity) + '\n')
    await rename(join(builds, '.current'), join(builds, 'current.json'))
    await prune(identity.id)
    console.log(`Published build ${identity.id}.`)
  } finally {
    await rm(next, { recursive: true, force: true })
  }
}

async function prune(current) {
  const dirs = (await readdir(builds, { withFileTypes: true })).filter((entry) => entry.isDirectory() && /^[0-9a-f]{16}$/.test(entry.name))
  const dated = await Promise.all(dirs.map(async ({ name }) => ({ name, time: (await stat(join(builds, name))).ctimeMs })))
  dated.sort((a, b) => b.time - a.time)
  const running = await readFile(join(builds, 'running.json'), 'utf8').then(
    (text) => JSON.parse(text).id,
    () => undefined,
  )
  for (const { name } of dated.slice(KEPT))
    if (name !== current && name !== running) await rm(join(builds, name), { recursive: true, force: true })
}

const START = `// Made by scripts/app.mjs: starts the current build.
const { app, dialog } = require('electron')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const builds = join(app.getPath('userData'), 'builds')
process.env.TOPOS_BUILDS = builds
try {
  const { id } = JSON.parse(readFileSync(join(builds, 'current.json'), 'utf8'))
  require(join(builds, id, 'apps/desktop/dist/main.cjs'))
} catch (error) {
  dialog.showErrorBox('Topos', 'No build to run. Run "pnpm app:publish" in the Topos repository.\\n\\n' + error)
  app.exit(1)
}
`

const plistValue = (plist, key) => execFileSync('plutil', ['-extract', key, 'raw', plist], { encoding: 'utf8' }).trim()

function isRunning() {
  try {
    execFileSync('pgrep', ['-f', `${installed}/Contents/MacOS/`])
    return true
  } catch {
    return false
  }
}

async function install() {
  if (process.platform !== 'darwin') throw new Error('Topos.app is for macOS')
  if (existsSync(installed)) {
    if (plistValue(join(installed, 'Contents/Info.plist'), 'CFBundleIdentifier') !== BUNDLE_ID)
      throw new Error(`${installed} is another app; not replacing it`)
    if (isRunning()) throw new Error('Topos is running; quit it first')
  }
  await publish()

  const desktop = join(repo, 'apps/desktop')
  // `electron` exports the path of its executable: Electron.app/Contents/MacOS/Electron
  const executable = createRequire(join(desktop, 'package.json'))('electron')
  const work = await mkdtemp(join(tmpdir(), 'topos-app-'))
  try {
    const bundle = join(work, 'Topos.app')
    run('ditto', [join(dirname(executable), '../..'), bundle])
    const contents = join(bundle, 'Contents')
    const plist = join(contents, 'Info.plist')

    await rename(join(contents, 'MacOS/Electron'), join(contents, 'MacOS/Topos'))
    const { version } = JSON.parse(readFileSync(join(desktop, 'package.json'), 'utf8'))
    for (const [key, value] of Object.entries({
      CFBundleName: 'Topos',
      CFBundleDisplayName: 'Topos',
      CFBundleExecutable: 'Topos',
      CFBundleIdentifier: BUNDLE_ID,
      CFBundleIconFile: 'topos.icns',
      CFBundleShortVersionString: version,
      CFBundleVersion: version,
      LSApplicationCategoryType: 'public.app-category.productivity',
    }))
      run('plutil', ['-replace', key, '-string', value, plist])
    // it vouches for Electron's own start page, which goes
    run('plutil', ['-remove', 'ElectronAsarIntegrity', plist])
    await rm(join(contents, 'Resources/default_app.asar'))
    await rm(join(contents, 'Resources/electron.icns'))

    const iconset = join(work, 'topos.iconset')
    await mkdir(iconset)
    for (const size of [16, 32, 128, 256, 512])
      for (const scale of [1, 2]) {
        const name = `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`
        const pixels = String(size * scale)
        run('sips', ['-z', pixels, pixels, join(desktop, 'assets/icon.png'), '--out', join(iconset, name)])
      }
    run('iconutil', ['-c', 'icns', iconset, '-o', join(contents, 'Resources/topos.icns')])

    const start = join(contents, 'Resources/app')
    await mkdir(start)
    await writeFile(join(start, 'package.json'), JSON.stringify({ name: 'topos', productName: 'Topos', version, main: 'main.cjs' }) + '\n')
    await writeFile(join(start, 'main.cjs'), START)

    run('codesign', ['--force', '--deep', '--sign', '-', bundle], { stdio: 'pipe' })
    run('codesign', ['--verify', '--deep', '--strict', bundle])
    await rm(installed, { recursive: true, force: true })
    run('ditto', [bundle, installed])
    console.log(`Installed ${installed}.`)
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

const command = process.argv[2]
if (command === 'publish') await publish()
else if (command === 'install') await install()
else {
  console.error('Usage: node scripts/app.mjs publish|install')
  process.exit(2)
}
