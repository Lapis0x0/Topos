import { useCallback, useMemo } from 'react'

import { useLanguage } from '../../../contexts/language-context.tsx'
import type { Mentionable } from '../../../types/mentionable.ts'
import { getMentionableName } from '../../../utils/chat/mentionable.ts'

/** What a mentionable is called in the text of a message, in the person's language. */
export function useMentionableName(): { unitLabels: Record<MentionUnit, string>; nameOf: (mentionable: Mentionable) => string } {
  const { t } = useLanguage()
  const unitLabels = useMemo(
    () => ({
      characters: t('common.characters', 'chars'),
      words: t('common.words', 'words'),
      wordsCharacters: t('common.wordsCharacters', 'words/chars'),
      rows: t('common.rows', 'rows'),
      columns: t('common.columns', 'columns'),
    }),
    [t],
  )
  const nameOf = useCallback((mentionable: Mentionable) => getMentionableName(mentionable, { unitLabels }), [unitLabels])
  return { unitLabels, nameOf }
}

type MentionUnit = 'characters' | 'words' | 'wordsCharacters' | 'rows' | 'columns'
