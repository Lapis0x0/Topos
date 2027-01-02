import { createElement } from 'react'
import type { ConversationComposer as Composer } from '@topos/agent/client'

/* Stands for `@topos/agent/client`, whose chat is large and has tests of its own: an input with nothing to choose by hand. */

type Props = Parameters<typeof Composer>[0]

/** What the composer was last given, for a test to do what a person would do there. */
export const composer: { props?: Props } = {}

export const ConversationTimeline = () => null

export function ConversationComposer(props: Props) {
  composer.props = props
  const { mode, extraModes = [], conversation, assistantId, modelId, context, onSent, onSubmitExtra, onTextChange } = props
  return createElement('textarea', {
    autoFocus: true,
    onChange: (event: { target: HTMLTextAreaElement }) => onTextChange?.(event.target.value),
    onKeyDown: (event: { key: string; currentTarget: HTMLTextAreaElement }) => {
      if (event.key !== 'Enter') return
      const text = event.currentTarget.value
      if (extraModes.some(({ id }) => id === mode)) return onSubmitExtra?.(mode, text)
      void conversation.send({ text, mode: mode as 'ask', assistantId, modelId, ...context?.() })
      onSent?.()
    },
  })
}
