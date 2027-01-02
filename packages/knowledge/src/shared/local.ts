export type LocalModelState =
  | { status: 'not-installed' }
  /** `engine`: the inference engine, downloaded once before the first model. */
  | { status: 'downloading'; part: 'engine' | 'model'; receivedBytes: number; totalBytes: number }
  | { status: 'ready' }
  | { status: 'failed'; error: string }
