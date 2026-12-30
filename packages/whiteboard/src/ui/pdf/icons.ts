// An icon-only button of the PDF reader's own chrome (./pdfReader.ts,
// ./pdfSearch.ts, ./readerPanel.ts, and the comment editor in
// ./annotationController.ts).

import { type BoardIconName, createIcon } from '../icons.ts'

export type ReaderIconName = BoardIconName

/** An icon-only button . Its name is the `aria-label`, which also shows as the
 * tooltip (platform/tooltips.ts). */
export function createReaderIconButton(
  doc: Document,
  className: string,
  icon: ReaderIconName,
  label: string,
  onClick: (event: MouseEvent) => void,
): HTMLButtonElement {
  const button = doc.createElement('button')
  button.type = 'button'
  button.className = `topos-whiteboard-icon-button ${className}`
  button.setAttribute('aria-label', label)
  button.appendChild(createIcon(doc, icon))
  button.addEventListener('click', (event) => {
    event.preventDefault()
    onClick(event)
  })
  return button
}
