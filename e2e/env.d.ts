// The development and test handle the client installs (apps/client/src/main.ts).
interface Window {
  topos?: {
    enable(name: 'wikilinks'): Promise<void>
    disable(name: 'wikilinks'): Promise<void>
    enabled(name: 'wikilinks'): boolean
    /** As much of the app's context as a test uses to set something up. */
    root: {
      config: { update(namespace: string, patch: Readonly<Record<string, unknown>>): Promise<void> }
      agent: { compose(draft: object): void }
    }
  }
}
