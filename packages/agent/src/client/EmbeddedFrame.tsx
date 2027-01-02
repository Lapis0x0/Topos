import type { Context } from '@topos/cordis'
import { type ReactNode, useState } from 'react'
import { LayerRootContext } from '../components/common/popover/layer-root.ts'
import type { App } from '../platform/app.ts'
import { Modals } from '../platform/modals.ts'
import { ChatProviders } from './ChatProviders.tsx'
import { useKeepFocus } from './useKeepFocus.ts'

/** The application as one part of an embedded chat sees it, with dialogs of its own. */
export function useOwnApp(ctx: Context): App {
  const [app] = useState(() => ctx.agent.createApp(new Modals()))
  return app
}

/** A part of the chat in another plugin's window. All it opens stays inside its own element, so that the focus does not leave it. */
export function EmbeddedFrame({ ctx, app, className, children }: { ctx: Context; app: App; className: string; children: ReactNode }) {
  const [element, setElement] = useState<HTMLElement | null>(null)
  useKeepFocus(element)
  return (
    <div ref={setElement} tabIndex={-1} className={`topos-agent-embedded ${className}`}>
      <LayerRootContext value={element}>
        <ChatProviders ctx={ctx} app={app}>
          {element && children}
        </ChatProviders>
      </LayerRootContext>
    </div>
  )
}
