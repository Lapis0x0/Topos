import { randomUUID } from 'node:crypto'
import { mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { originOf, type SecretsChange, type SecretsInfo } from '../shared/index.ts'

/** What goes out with a provider's requests and nowhere else. */
export interface ProviderSecrets {
  key?: string
  /** Values of headers the person added: they are as likely to hold a token as the key is. */
  headers: Record<string, string>
}

interface SecretsFile extends ProviderSecrets {
  /** The only host they are sent to. */
  origin: string
}

const NOTHING: ProviderSecrets = { headers: {} }

/**
 * The keys of the model providers: one file for each provider in the data
 * folder of this machine, which only its owner may read. They are not in the
 * vault, whose files every client reads and people sync and share.
 *
 * A key belongs to the address it was given for. The address is in the
 * vault's configuration, so a client, or a vault from someone else, could
 * otherwise name its own and be sent the key.
 */
export class Secrets {
  private readonly dir: string

  constructor(
    dataDir: string,
    private readonly vault: string,
  ) {
    this.dir = join(dataDir, 'model-keys')
  }

  /** The secrets for requests to `baseUrl`; nothing when they were given for another host. */
  async read(providerId: string, baseUrl: string): Promise<ProviderSecrets> {
    const file = await this.load(providerId)
    return file && file.origin === originOf(baseUrl) ? file : NOTHING
  }

  async info(providerId: string, baseUrl: string): Promise<SecretsInfo> {
    const { key, headers } = await this.read(providerId, baseUrl)
    return { key: !!key, headers: Object.keys(headers) }
  }

  async change(providerId: string, { baseUrl, key, headers }: SecretsChange): Promise<void> {
    const origin = originOf(baseUrl)
    if (!origin) throw new Error('not an http address')
    const kept = await this.read(providerId, baseUrl)
    const next: SecretsFile = { origin, headers: {} }
    const nextKey = key === undefined ? kept.key : key.trim()
    if (nextKey) next.key = nextKey
    for (const { name, value } of headers) {
      const nextValue = value ?? kept.headers[name]
      if (name.trim() && nextValue !== undefined) next.headers[name.trim()] = nextValue
    }
    if (!next.key && Object.keys(next.headers).length === 0) return this.forget(providerId)
    await mkdir(this.dir, { recursive: true, mode: 0o700 })
    await this.keepOutOfVault()
    // written beside it and moved over it: never half a file, and never one with looser permissions than these
    const draft = join(this.dir, `.${randomUUID()}`)
    try {
      await writeFile(draft, JSON.stringify(next), { mode: 0o600 })
      await rename(draft, this.pathOf(providerId))
    } catch (error) {
      await rm(draft, { force: true })
      throw error
    }
  }

  async forget(providerId: string): Promise<void> {
    await rm(this.pathOf(providerId), { force: true })
  }

  private async load(providerId: string): Promise<SecretsFile | null> {
    try {
      return JSON.parse(await readFile(this.pathOf(providerId), 'utf8')) as SecretsFile
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
  }

  private async keepOutOfVault(): Promise<void> {
    const path = relative(await realpath(this.vault), await realpath(this.dir))
    if (path !== '..' && !path.startsWith(`..${sep}`))
      throw new Error('the data folder is inside the vault; start the host with another --data')
  }

  /** Provider ids come from a file anyone may have written: no id leads out of the folder. */
  private pathOf(providerId: string): string {
    return join(this.dir, `${encodeURIComponent(providerId)}.json`)
  }
}
