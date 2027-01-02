// The development and test handle the client installs (apps/client/src/main.ts).
interface Window {
  topos?: {
    enable(name: 'wikilinks' | 'yolo' | 'whiteboard'): Promise<void>
    disable(name: 'wikilinks' | 'yolo' | 'whiteboard'): Promise<void>
    enabled(name: 'wikilinks' | 'yolo' | 'whiteboard'): boolean
    /** As much of the app's context as a test uses to set something up. */
    root: {
      workspace: { open(address: string): unknown; openModal(address: string): unknown }
      settings: {
        sections: {
          getSnapshot(): readonly {
            id: string
            component?: unknown
            items?: (t: (key: string, params?: Record<string, string | number>) => string) => { label: string; under?: string }[]
          }[]
        }
      }
      actions: { list: { getSnapshot(): readonly { id: string }[] } }
      views: { definitions: { getSnapshot(): readonly { id: string }[] } }
      events: object
      vaultOps: { rename(from: string, to: string): Promise<unknown> }
      i18n: { t(key: string, params?: Record<string, string | number>): string }
      config: { update(namespace: string, patch: Readonly<Record<string, unknown>>): Promise<void> }
      remote: {
        service(name: 'models'): {
          setSecrets(providerId: string, change: { baseUrl: string; key: string; headers: [] }): Promise<void>
        }
        service(name: 'whiteboard'): {
          setCacheLimit(limit: number | null): Promise<unknown>
          cachePicture(kind: 'image', group: string, version: number, key: string, data: Uint8Array, picture: object): Promise<void>
          cachedPicture(kind: 'image', group: string, version: number, key: string): Promise<Uint8Array<ArrayBuffer> | null>
        }
        service(name: 'agent'): {
          tools(): Promise<readonly { name: string }[]>
          warmRuntime(runtime: string): Promise<void>
        }
      }
      agent: {
        compose(draft: object): void
        /** The conversations at work. */
        connection: { runs: { getSnapshot(): readonly unknown[] } }
        embed(): {
          state: { getSnapshot(): { hasMessages: boolean; running: boolean } }
          send(message: object): Promise<void>
          openInChat(): void
          dispose(): void
        }
      }
    }
  }
}
