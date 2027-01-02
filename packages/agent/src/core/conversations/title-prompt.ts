/** What the `title` model is told unless the person says otherwise. */
export const DEFAULT_CHAT_TITLE_PROMPT = {
  en: 'You are a title generator. Generate a concise conversation title based on the first user message. Output the title only.',
  zh: '你是一个标题生成器。请基于用户首条消息生成一个简洁的会话标题，直接输出标题本身。',
} as const
