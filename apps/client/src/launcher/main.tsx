/**
 * The desktop app's vault manager, a page of its own (launcher.html) that
 * the main process shows when no vault is open, or when a vault's window
 * asks for it. It has no host behind it: everything goes through
 * `window.toposDesktop`, which only the desktop app provides.
 */
import '@topos/ui/styles.css'
import './launcher.css'
import { createRoot } from 'react-dom/client'
import { Launcher } from './Launcher.tsx'
import { textFor } from './text.ts'

const desktop = window.toposDesktop
const root = document.getElementById('launcher')!
document.documentElement.dataset.platform = desktop?.platform
if (desktop) createRoot(root).render(<Launcher desktop={desktop} text={textFor(navigator.languages)} />)
else root.textContent = 'The vault manager runs in the Topos desktop app.'
