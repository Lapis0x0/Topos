// Look into the Topos that is open on this Mac, over the Chrome DevTools
// Protocol: the same window the person sees, never raised or focused.
//
//   node scripts/devtools.mjs start            restart Topos.app in the background with the debugging port
//   node scripts/devtools.mjs targets          its windows
//   node scripts/devtools.mjs eval '<js>'      run in the page; a body with `;` or a newline needs `return`
//   node scripts/devtools.mjs logs [n]         the console's last messages and errors, also from before
//   node scripts/devtools.mjs shot [file.png]  a screenshot of the page
//   node scripts/devtools.mjs mem              heap and element counts
//   node scripts/devtools.mjs scroll [css]     scroll the note (or `css`) and report its frames
//       --profile   what the main thread ran    --trace <file>   a trace for chrome://tracing
//
// The port has no password: whatever runs on this Mac can use it while it is
// open, so the app does not open it by itself. TOPOS_DEBUG_PORT picks another
// one, for example of a separate instance started with --remote-debugging-port.
import { execFileSync } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const PORT = Number(process.env.TOPOS_DEBUG_PORT ?? 9223)
const [command, ...args] = process.argv.slice(2)

const flag = (name) => {
  const at = args.indexOf(name)
  return at >= 0 && args.splice(at, 1).length > 0
}
const option = (name) => {
  const at = args.indexOf(name)
  return at >= 0 ? args.splice(at, 2)[1] : undefined
}

async function targets() {
  let response
  try {
    response = await fetch(`http://127.0.0.1:${PORT}/json`)
  } catch {
    throw new Error(`nothing listens on ${PORT}; run "node scripts/devtools.mjs start" (it restarts Topos.app)`)
  }
  return (await response.json()).filter((target) => target.type === 'page')
}

/** The open vault's window, not that of its settings. The vault manager is one only when there is no other. */
async function connect() {
  const pages = await targets()
  const page = pages.find((target) => !target.url.startsWith('topos:') && !target.url.includes('settings=')) ?? pages[0]
  if (!page) throw new Error('Topos has no window open')
  const socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((done, fail) => {
    socket.onopen = done
    socket.onerror = () => fail(new Error('could not connect to the window'))
  })
  const calls = new Map()
  const listeners = new Map()
  let next = 1
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (!message.id) return listeners.get(message.method)?.(message.params)
    const { done, fail } = calls.get(message.id)
    calls.delete(message.id)
    if (message.error) fail(new Error(message.error.message))
    else done(message.result)
  }
  const send = (method, params = {}) =>
    new Promise((done, fail) => {
      calls.set(next, { done, fail })
      socket.send(JSON.stringify({ id: next++, method, params }))
    })
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }
  return { send, evaluate, on: (event, listener) => listeners.set(event, listener), close: () => socket.close() }
}

async function start() {
  const running = () => {
    try {
      execFileSync('pgrep', ['-f', '^/Applications/Topos.app/Contents/MacOS/Topos'])
      return true
    } catch {
      return false
    }
  }
  if (running()) execFileSync('osascript', ['-e', 'quit app "Topos"'])
  for (let i = 0; running(); i++) {
    if (i === 50) throw new Error('Topos did not quit')
    await sleep(200)
  }
  execFileSync('open', ['-g', '-a', 'Topos', '--args', `--remote-debugging-port=${PORT}`])
  for (let i = 0; i < 50; i++) {
    await sleep(200)
    const pages = await targets().catch(() => [])
    if (pages.length > 0) return console.log(`Topos runs in the background; port ${PORT} is open until it quits.`)
  }
  throw new Error('Topos did not open a window in time')
}

async function logs(page) {
  const entries = []
  const text = (arg) => (arg.type === 'string' ? arg.value : (arg.description ?? JSON.stringify(arg.value ?? arg.type)))
  page.on('Runtime.consoleAPICalled', (e) => entries.push([e.timestamp, e.type, e.args.map(text).join(' ')]))
  page.on('Runtime.exceptionThrown', (e) =>
    entries.push([e.timestamp, 'exception', e.exceptionDetails.exception?.description ?? e.exceptionDetails.text]),
  )
  page.on('Log.entryAdded', ({ entry }) => entries.push([entry.timestamp, entry.level, `${entry.text} ${entry.url ?? ''}`]))
  // both send what was kept from before first
  await page.send('Runtime.enable')
  await page.send('Log.enable')
  await sleep(200)
  entries.sort((a, b) => a[0] - b[0])
  for (const [time, level, message] of entries.slice(-Number(args[0] ?? 100)))
    console.log(`${new Date(time).toISOString().slice(11, 23)} [${level}] ${message}`)
  console.log(`# ${entries.length} in all`)
}

/** Functions by the time spent in themselves. */
function report({ nodes, samples, timeDeltas }) {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const spent = new Map()
  samples.forEach((id, i) => {
    const { functionName, url, lineNumber } = byId.get(id).callFrame
    const key = `${functionName || '(anonymous)'} ${url.split('/').pop()}:${lineNumber + 1}`
    spent.set(key, (spent.get(key) ?? 0) + timeDeltas[i] / 1000)
  })
  for (const [key, ms] of [...spent].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(ms.toFixed(1).padStart(9), key)
}

async function scroll(page) {
  const profile = flag('--profile')
  const trace = option('--trace')
  const selector = args[0] ?? '.topos-pane[data-area="stage"]:not([hidden]) .cm-scroller'
  const find = `document.querySelector(${JSON.stringify(selector)})`
  // a window in the background draws as if it were in front, and stays where it is
  await page.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  const box = await page.evaluate(`(() => {
    const el = ${find}
    if (!el) return null
    const { x, y, width, height } = el.getBoundingClientRect()
    return { x: x + width / 2, y: y + height / 2, was: el.scrollTop, far: Math.min(el.scrollHeight - el.clientHeight, 8000) }
  })()`)
  if (!box) throw new Error(`nothing matches ${selector}`)
  const events = []
  try {
    await page.evaluate(`new Promise((done) => { ${find}.scrollTop = 0; setTimeout(done, 300) })`)
    await page.evaluate(`(() => {
      const frames = (window.__frames = [])
      let last = performance.now()
      const step = (now) => { frames.push(now - last); last = now; if (window.__frames === frames) requestAnimationFrame(step) }
      requestAnimationFrame(step)
    })()`)
    if (profile) {
      await page.send('Profiler.enable')
      await page.send('Profiler.setSamplingInterval', { interval: 200 })
      await page.send('Profiler.start')
    }
    if (trace) {
      page.on('Tracing.dataCollected', ({ value }) => events.push(...value))
      const categories = 'cc,viz,blink,benchmark,input,gpu,devtools.timeline,disabled-by-default-devtools.timeline,toplevel,__metadata'
      await page.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: categories.split(',') } })
    }
    for (const direction of [-1, 1, -1, 1])
      await page.send('Input.synthesizeScrollGesture', {
        x: box.x,
        y: box.y,
        yDistance: direction * box.far,
        speed: 8000,
        gestureSourceType: 'mouse',
      })
    const frames = await page.evaluate('(() => { const f = window.__frames; delete window.__frames; return f.sort((a, b) => a - b) })()')
    if (trace) {
      const complete = new Promise((done) => page.on('Tracing.tracingComplete', done))
      await page.send('Tracing.end')
      await complete
      await writeFile(trace, JSON.stringify({ traceEvents: events }))
    }
    const at = (share) => frames[Math.floor(frames.length * share)].toFixed(1)
    const slow = frames.filter((ms) => ms > frames[frames.length >> 1] * 1.5).length
    console.log(`${frames.length} frames, ms: median ${at(0.5)}, 95% ${at(0.95)}, 99% ${at(0.99)}, longest ${at(0.9999)}; ${slow} slow`)
    if (profile) report((await page.send('Profiler.stop')).profile)
  } finally {
    await page.evaluate(`void (${find}.scrollTop = ${box.was})`)
    await page.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  }
}

const inPage = {
  logs,
  scroll,
  async eval(page) {
    const code = args.join(' ')
    const body = /;|\n/.test(code) ? code : `return (${code})`
    const value = await page.evaluate(`(async () => { ${body} })()`)
    console.log(typeof value === 'string' ? value : (JSON.stringify(value, null, 2) ?? 'undefined'))
  },
  async shot(page) {
    const file = args[0] ?? join(tmpdir(), 'topos.png')
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
    await writeFile(file, Buffer.from(data, 'base64'))
    console.log(file)
  },
  async mem(page) {
    const { usedSize, totalSize } = await page.send('Runtime.getHeapUsage')
    const { documents, nodes, jsEventListeners } = await page.send('Memory.getDOMCounters')
    const mb = (bytes) => Math.round(bytes / 1048576)
    console.log({ heapMB: mb(usedSize), heapTotalMB: mb(totalSize), documents, nodes, jsEventListeners })
  },
}

try {
  if (command === 'start') await start()
  else if (command === 'targets') for (const { id, title, url } of await targets()) console.log(id, title, url)
  else if (inPage[command]) {
    const page = await connect()
    try {
      await inPage[command](page)
    } finally {
      page.close()
    }
  } else {
    console.error(`Usage: node scripts/devtools.mjs start|targets|${Object.keys(inPage).join('|')}`)
    process.exitCode = 2
  }
} catch (error) {
  console.error(`devtools: ${error.message}`)
  process.exitCode = 1
}
