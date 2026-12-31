export type AssistantActionSurfacePreset = {
  showInlineInfo: boolean
  showRetryAction: boolean
  showInsertAction: boolean
  showCopyAction: boolean
  showQuoteAction: boolean
}

/** What the end of an answer offers. The reply's stats show only when the person turned them on. */
export const chatActionPreset = ({ showResponseInfo }: { showResponseInfo: boolean }): AssistantActionSurfacePreset => ({
  showInlineInfo: showResponseInfo,
  showRetryAction: true,
  showInsertAction: true,
  showCopyAction: true,
  showQuoteAction: true,
})
