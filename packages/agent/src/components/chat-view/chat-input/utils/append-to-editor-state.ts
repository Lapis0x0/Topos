import {
  $createLineBreakNode,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  $nodesOfType,
  createEditor,
  type SerializedEditorState,
  type SerializedElementNode,
} from 'lexical'

import type { Mentionable } from '../../../../types/mentionable.ts'
import { getMentionableKey, serializeMentionable } from '../../../../utils/chat/mentionable.ts'
import { $createMentionNode, MentionNode, type SerializedMentionNode } from '../plugins/mention/MentionNode.ts'
import { SkillNode } from '../plugins/mention/SkillNode.ts'

/** A draft that begins with a mention, unless it is in it already. */
export function leadWithMention(state: SerializedEditorState, mention: { mentionable: Mentionable; name: string }): SerializedEditorState {
  const [lead] = appendToEditorState(null, { mention }).root.children as SerializedElementNode[]
  const [first, ...rest] = state.root.children as SerializedElementNode[]
  if (!first) return appendToEditorState(null, { mention })
  const key = getMentionableKey(serializeMentionable(mention.mentionable))
  const has = (state.root.children as SerializedElementNode[]).some(({ children }) =>
    (children ?? []).some((node) => 'mentionable' in node && getMentionableKey((node as SerializedMentionNode).mentionable) === key),
  )
  if (has) return state
  const children = [{ ...first, children: [...lead!.children, ...first.children] }, ...rest]
  return { ...state, root: { ...state.root, children } }
}

/** A draft with a mention and a text on a new line after it. A mention that is in it already is not repeated. */
export function appendToEditorState(
  state: SerializedEditorState | null,
  { mention, text = '' }: { mention?: { mentionable: Mentionable; name: string }; text?: string },
): SerializedEditorState {
  const editor = createEditor({
    nodes: [MentionNode, SkillNode],
    onError: (error) => {
      throw error
    },
  })
  if (state?.root.children.length) editor.setEditorState(editor.parseEditorState(state))
  editor.update(
    () => {
      const root = $getRoot()
      const last = root.getLastChild()
      const paragraph = $isElementNode(last) ? last : $createParagraphNode()
      if (paragraph !== last) root.append(paragraph)
      const serialized = mention && serializeMentionable(mention.mentionable)
      const isNew = serialized && !$nodesOfType(MentionNode).some((node) => keyOf(node) === getMentionableKey(serialized))
      if (!isNew && !text) return
      if (root.getTextContent().trim()) paragraph.append($createLineBreakNode())
      if (isNew) paragraph.append($createMentionNode(mention.name, serialized), $createTextNode(' '))
      text.split('\n').forEach((line, index) => {
        if (index > 0) paragraph.append($createLineBreakNode())
        if (line) paragraph.append($createTextNode(line))
      })
    },
    { discrete: true },
  )
  return editor.getEditorState().toJSON()
}

const keyOf = (node: MentionNode) => getMentionableKey(node.getMentionable())
