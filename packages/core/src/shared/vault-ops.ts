import { Service, type Context } from '@topos/cordis'

/** Vault operations that keep links consistent, the same on the host and the client. */
export interface VaultOperationsApi {
  /**
   * Rename or move a file or folder and update every link to what moved (and
   * every relative link inside what moved), as Obsidian does. Returns the
   * paths of the files whose links were rewritten.
   */
  rename(from: string, to: string): Promise<{ updated: string[] }>
}

/**
 * Service definition of the vault operations (`ctx.vaultOps`). The host
 * implements it on the file system and the metadata index; the client asks
 * the host over RPC.
 */
export abstract class VaultOps extends Service implements VaultOperationsApi {
  constructor(ctx: Context) {
    super(ctx, 'vaultOps')
  }

  abstract rename(from: string, to: string): Promise<{ updated: string[] }>
}

declare module '@topos/cordis' {
  interface Context {
    vaultOps: VaultOps
  }
}
