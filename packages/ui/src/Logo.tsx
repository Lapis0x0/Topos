/** The icon's three cards: the bar, the stem, and the small new card. */
export const LOGO_CARDS = {
  bar: 'M14.12 21.05 L44.12 13.25 L42.17 19.75 L12.18 27.55 Z',
  stem: 'M21.62 31.75 L31.62 29.15 L25.93 48.15 L15.93 50.75 Z',
  new: 'M44.33 23.25 L51.83 21.30 L49.58 28.80 L42.08 30.75 Z',
} as const

/** The app's icon, the same in both schemes. Decorative unless it is given a label. */
export function Logo({ size, label }: { size: number; label?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <rect width="64" height="64" rx="15" fill="#5b3cc4" />
      <g strokeLinejoin="round" strokeWidth="1.8">
        <path d={LOGO_CARDS.bar} fill="#ffffff" stroke="#ffffff" />
        <path d={LOGO_CARDS.stem} fill="#ffffff" stroke="#ffffff" />
        <path d={LOGO_CARDS.new} fill="#ffd75e" stroke="#ffd75e" />
      </g>
    </svg>
  )
}
