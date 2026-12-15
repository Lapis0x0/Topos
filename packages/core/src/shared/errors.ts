/**
 * Error codes that cross the host/client boundary. A `ToposError` thrown by a
 * host service arrives at the client as a `ToposError` with the same code, so
 * callers branch on `code`, never on the message text.
 */
export type ToposErrorCode =
  | 'INVALID_PATH'
  | 'INVALID_ADDRESS'
  | 'NOT_FOUND'
  | 'ALREADY_EXISTS'
  | 'IS_DIRECTORY'
  | 'NOT_DIRECTORY'
  | 'UNAUTHORIZED'
  | 'DISCONNECTED'
  | 'UNKNOWN_METHOD'
  | 'INTERNAL'

/** An expected failure with a stable code; the message is for logs, not for branching. */
export class ToposError extends Error {
  override name = 'ToposError'

  constructor(
    readonly code: ToposErrorCode,
    message: string,
  ) {
    super(message)
  }
}

/** Whether `value` is a `ToposError` with `code` (or with any code when `code` is omitted). */
export function isToposError(value: unknown, code?: ToposErrorCode): value is ToposError {
  return value instanceof ToposError && (code === undefined || value.code === code)
}
