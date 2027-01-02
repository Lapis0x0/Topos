import { StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'

/** What the open question is about stays marked while the focus is in the question; `busy` while it is being answered. */
export const setAsked = StateEffect.define<{ from: number; to: number; busy: boolean } | null>()

export const askedField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    value = value.map(transaction.changes)
    for (const effect of transaction.effects)
      if (effect.is(setAsked)) {
        const { from, to, busy } = effect.value ?? { from: 0, to: 0, busy: false }
        value =
          to > from
            ? Decoration.set(
                Decoration.mark({ class: 'topos-writing-asked', attributes: busy ? { 'data-busy': '' } : undefined }).range(from, to),
              )
            : Decoration.none
      }
    return value
  },
  provide: (field) => EditorView.decorations.from(field),
})
