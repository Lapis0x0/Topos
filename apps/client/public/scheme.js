/*
 * Light or dark, decided before anything is drawn: `data-scheme` on the root
 * element picks the colours in tokens.css. A plain blocking script, because a
 * page drawn in the wrong scheme first would flash. The choice itself is kept
 * with the vault (packages/core/src/client/appearance.ts), which leaves a copy
 * here for the next start; without one the system decides.
 */
;(() => {
  const system = matchMedia('(prefers-color-scheme: dark)')
  const apply = () => {
    let own = null
    try {
      own = localStorage.getItem('topos.scheme')
    } catch {
      // no storage: the system decides
    }
    document.documentElement.dataset.scheme = own === 'light' || own === 'dark' ? own : system.matches ? 'dark' : 'light'
  }
  apply()
  system.addEventListener('change', apply)
  // the choice changed, here or in another tab
  addEventListener('storage', apply)
  addEventListener('topos:scheme', apply)
})()
