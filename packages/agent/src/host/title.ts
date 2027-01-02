import { ModelError, type Models } from '@topos/models/shared'

const TIMEOUT = 10_000
const RETRIES = 2

const pointless = (error: unknown) =>
  error instanceof ModelError &&
  (error.code === 'no-model' ||
    error.code === 'no-key' ||
    (error.status !== undefined && error.status >= 400 && error.status < 500 && error.status !== 429))

/** A title for a conversation that began with `input`; `null` without a model for it. Throws when the model fails. */
export async function generateTitle(models: Pick<Models, 'stream' | 'resolve'>, input: string, prompt: string): Promise<string | null> {
  if (!models.resolve('title')) return null
  for (let attempt = 0; ; attempt++) {
    try {
      let text = ''
      const pieces = models.stream({
        model: 'title',
        system: prompt,
        messages: [{ role: 'user', content: `User first message:\n${input}` }],
        signal: AbortSignal.timeout(TIMEOUT),
      })
      for await (const piece of pieces) text += piece
      return (
        text
          .trim()
          .replace(/^["']+|["']+$/g, '')
          .trim() || null
      )
    } catch (error) {
      if (attempt >= RETRIES || pointless(error)) throw error
      await new Promise((done) => setTimeout(done, 300 * (attempt + 1)))
    }
  }
}
