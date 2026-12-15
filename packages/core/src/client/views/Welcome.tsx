import { Button } from '@topos/ui'
import { AddressRow } from '../framework/AddressViews.tsx'
import { hotkeyLabel } from '../hotkeys.ts'
import { useFramework, useObservable, useT } from '../ui/hooks.ts'

const RECENT = 6

/** What an empty stage shows: how to start, and the notes changed last. */
export function Welcome() {
  const ctx = useFramework()
  const t = useT(ctx)
  const entries = useObservable(ctx.vault.entries)
  useObservable(ctx.actions.list)
  const recent = entries
    .filter((entry) => entry.kind === 'file')
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, RECENT)
  const hint = (id: string) => {
    const action = ctx.actions.get(id)
    const hotkey = action && ctx.actions.hotkeyOf(action)
    return hotkey ? ` ${hotkeyLabel(hotkey)}` : ''
  }
  return (
    <div className="topos-welcome">
      <h1 className="topos-welcome-title">{t('core.welcome.title')}</h1>
      <div className="topos-welcome-actions">
        <Button variant="primary" icon="new" onClick={() => ctx.actions.run('file.new')}>
          {t('core.file.newNote') + hint('file.new')}
        </Button>
        <Button icon="search" onClick={() => ctx.actions.run('app.switcher')}>
          {t('core.command.switcher') + hint('app.switcher')}
        </Button>
      </div>
      {recent.length > 0 && (
        <div className="topos-welcome-recent" role="list" aria-label={t('core.welcome.recent')}>
          <div className="topos-welcome-heading">{t('core.welcome.recent')}</div>
          {recent.map((entry) => (
            <AddressRow
              key={entry.path}
              role="listitem"
              address={entry.path}
              trailing="location"
              onClick={(event) => ctx.workspace.open(entry.path, { newTab: event.metaKey || event.ctrlKey })}
            />
          ))}
        </div>
      )}
    </div>
  )
}
