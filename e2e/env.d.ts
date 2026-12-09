// The development and test handle the client installs (apps/client/src/main.ts).
interface Window {
  topos?: {
    enable(name: 'wikilinks'): Promise<void>
    disable(name: 'wikilinks'): Promise<void>
    enabled(name: 'wikilinks'): boolean
  }
}
