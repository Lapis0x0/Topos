// The development and test handle the client installs (apps/client/src/main.ts).
interface Window {
  topos?: {
    enable(name: 'wikilinks'): Promise<void>
    disable(name: 'wikilinks'): Promise<void>
    enabled(name: 'wikilinks'): boolean
    /** As much of the app's context as a test uses to set something up. */
    root: {
      workspace: { open(address: string): unknown; openModal(address: string): unknown }
      config: { update(namespace: string, patch: Readonly<Record<string, unknown>>): Promise<void> }
      remote: {
        service(name: 'models'): {
          setSecrets(providerId: string, change: { baseUrl: string; key: string; headers: [] }): Promise<void>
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
