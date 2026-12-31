import type { ChatModel, ChatModelModality } from '../../types/chat-model.types.ts'

function getModalities(model: ChatModel | null | undefined): ChatModelModality[] {
  return model?.modalities && model.modalities.length > 0 ? model.modalities : (['text'] as ChatModelModality[])
}

export function chatModelSupportsVision(model: ChatModel | null | undefined): boolean {
  return getModalities(model).includes('vision')
}

/**
 * Whether the model accepts native PDF document input (Gemini inlineData /
 * Anthropic document block). When false, the request pipeline strips PDF
 * document parts and replaces them with extracted plain text before the
 * adapter sees the messages.
 */
export function chatModelSupportsPdf(model: ChatModel | null | undefined): boolean {
  return getModalities(model).includes('pdf')
}
