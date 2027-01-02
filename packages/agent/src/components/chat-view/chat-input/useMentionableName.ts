import { useMemo } from 'react'

import { type Translate, useLanguage } from '../../../contexts/language-context.tsx'
import type { Mentionable } from '../../../types/mentionable.ts'
import { getMentionableName } from '../../../utils/chat/mentionable.ts'

/** What a mentionable is called in the text of a message, in the person's language. */
export function mentionableNames(t: Translate) {
  const unitLabels = {
    characters: t('common.characters', 'chars'),
    words: t('common.words', 'words'),
    wordsCharacters: t('common.wordsCharacters', 'words/chars'),
    rows: t('common.rows', 'rows'),
    columns: t('common.columns', 'columns'),
  }
  return { unitLabels, nameOf: (mentionable: Mentionable) => getMentionableName(mentionable, { unitLabels }) }
}

export function useMentionableName() {
  const { t } = useLanguage()
  return useMemo(() => mentionableNames(t), [t])
}
