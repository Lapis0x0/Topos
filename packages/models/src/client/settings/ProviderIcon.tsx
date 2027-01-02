import type { ProviderPreset } from '../../shared/index.ts'

const logos = Object.fromEntries(
  Object.entries(import.meta.glob<string>('../../assets/provider-icons/*.svg', { eager: true, import: 'default' })).map(([path, url]) => [
    path.slice(path.lastIndexOf('/') + 1, -'.svg'.length),
    url,
  ]),
)

/** A provider's logo, else its letters. */
export function ProviderIcon({ preset: { id, monogram, tint } }: { preset: ProviderPreset }) {
  const logo = logos[id]
  return (
    <span className="topos-models-icon" data-tint={tint} data-kind={logo ? 'logo' : id === 'custom' ? 'custom' : 'letters'}>
      {logo ? <img src={logo} alt="" draggable={false} /> : monogram}
    </span>
  )
}
