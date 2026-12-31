type TextContent = {
  type: 'text'
  text: string
}

type ImageContentPart = {
  type: 'image_url'
  image_url: {
    url: string // URL or base64 encoded image data
    cacheKey?: string // Global image cache key (stripped before sending to LLM)
  }
}

// Native document (currently PDF) input. The base64 bytes are forwarded to
// providers that advertise the 'pdf' modality:
//   • anthropic       → document block (base64 source)
//   • gemini          → inlineData (mimeType + data)
//   • openai-compatible → OpenAI `file` content part (file_data data-URL),
//     the de-facto format adopted by OpenRouter and most proxies that fan out
//     to PDF-capable upstreams. Proxies that don't speak it return their own
//     error, which is more useful than ours.
// For models without the 'pdf' modality, the request pipeline converts this
// part into extracted plain text upstream of the adapter.
type DocumentContentPart = {
  type: 'document'
  mediaType: 'application/pdf'
  name: string
  data: string // base64-encoded document bytes
  pageCount?: number
}

export type ContentPart = TextContent | ImageContentPart | DocumentContentPart
