import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { HF_MIRROR_LOCAL_EMBEDDING_ENDPOINT } from '../../domain/catalog.ts'
import { downloadFileResumable } from './download.ts'
import { extractTarball } from './tar.ts'

/**
 * The inference engine of local embedding models: Transformers.js on ONNX
 * Runtime. It is large and most vaults never need it, so the app does not ship
 * it: it is downloaded from the npm registry, checked against the hashes here,
 * into the machine's data folder when the first local model is. Nothing is
 * compiled: ONNX Runtime comes with its binaries.
 */

interface Package {
  name: string
  version: string
  sha512: string
}

const PACKAGES: readonly Package[] = [
  {
    name: '@huggingface/transformers',
    version: '4.2.0',
    sha512:
      'f01442a01307d17b1668421a9ae4742eb24601f7ed80701f6f656b7dfcb454a952004fcc9d4279fe1ff34df10fddf0c87edfa793b4ea07cc571320011a2b418d',
  },
  {
    name: 'onnxruntime-node',
    version: '1.24.3',
    sha512:
      '247efe7336dcf002c0f35f6f95381c57e436d78ffe56319e0470e35fcd7e6420f43c254220518536d4f4578b171bfd495f2a4a3e049c41c0778a3fe19376274e',
  },
  {
    name: 'onnxruntime-common',
    version: '1.24.3',
    sha512:
      '19eb8f64ee94fcb0495efc1d6aa1dbb949a85e211d7828d68bf106ed8d473670f0258ba4e9651b357a45ea5b92518f32012ba5ddc99494b1ab0822f5660557a8',
  },
  {
    name: '@huggingface/jinja',
    version: '0.5.9',
    sha512:
      'b964c6fa5dd5251b25ec45f1622cee2f73fe7023e8737711a9b59645c40dd0585e8d17db76ad113610a66d8fd80ed9d3733f6271d2d8b8b0e3b27cf877c24cbb',
  },
  {
    name: '@huggingface/tokenizers',
    version: '0.1.3',
    sha512:
      'f2b17f4514f5d2efa49fb62e51b520d0e177d0af2b8d373bf1a1e9c53faa275b964aac53d4c1e2f3ef65b7061f905609cd3fe84beab0dc955f1ed34c18076ac8',
  },
]

/** What the tarballs weigh together, for the progress bar. */
export const RUNTIME_DOWNLOAD_BYTES = 89_000_000

const VERSION = `transformers-${PACKAGES[0]!.version}-${process.platform}-${process.arch}`

export const runtimeDir = (dataDir: string) => join(dataDir, 'embedding', 'runtime', VERSION)

/** The module the worker imports. */
export const transformersEntry = (dataDir: string) =>
  join(runtimeDir(dataDir), 'node_modules/@huggingface/transformers/dist/transformers.node.mjs')

export async function isRuntimeInstalled(dataDir: string): Promise<boolean> {
  return readFile(join(runtimeDir(dataDir), 'installed.json')).then(
    () => true,
    () => false,
  )
}

const registryFor = (endpoint: string) =>
  endpoint === HF_MIRROR_LOCAL_EMBEDDING_ENDPOINT ? 'https://registry.npmmirror.com' : 'https://registry.npmjs.org'

/** Of ONNX Runtime's binaries, only this machine's. */
const keepFor = (name: string) => (path: string) =>
  name !== 'onnxruntime-node' || !path.startsWith('bin/') || path.startsWith(`bin/napi-v6/${process.platform}/${process.arch}/`)

export async function installRuntime(
  dataDir: string,
  options: { endpoint: string; fetch: typeof fetch; signal?: AbortSignal; onProgress?: (receivedBytes: number) => void },
): Promise<void> {
  if (await isRuntimeInstalled(dataDir)) return
  const target = runtimeDir(dataDir)
  const downloads = join(dataDir, 'embedding', 'downloads')
  const staging = `${target}.partial`
  await rm(staging, { recursive: true, force: true })
  let before = 0
  for (const { name, version, sha512 } of PACKAGES) {
    const file = join(downloads, `${name.replace('/', '+')}-${version}.tgz`)
    let size = 0
    await downloadFileResumable({
      fetch: options.fetch,
      url: `${registryFor(options.endpoint)}/${name}/-/${name.slice(name.indexOf('/') + 1)}-${version}.tgz`,
      destPath: file,
      partialPath: `${file}.partial`,
      checksum: { algorithm: 'sha512', hex: sha512 },
      signal: options.signal,
      onProgress: (bytes) => options.onProgress?.(before + (size = bytes)),
    })
    before += size
    await extractTarball(file, join(staging, 'node_modules', name), keepFor(name))
    await rm(file, { force: true })
  }
  // Transformers.js loads an image library when imported; text embedding never uses it
  const stub = join(staging, 'node_modules/sharp')
  await mkdir(stub, { recursive: true })
  await writeFile(join(stub, 'package.json'), '{"name":"sharp","type":"module","exports":"./index.js"}\n')
  await writeFile(join(stub, 'index.js'), "export default () => { throw new Error('no image support') }\n")
  await writeFile(join(staging, 'installed.json'), JSON.stringify({ packages: PACKAGES.map((p) => `${p.name}@${p.version}`) }) + '\n')
  await rm(target, { recursive: true, force: true })
  await rename(staging, target)
}
