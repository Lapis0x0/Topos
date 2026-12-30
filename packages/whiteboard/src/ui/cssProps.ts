/** Set inline styles and custom properties by their CSS names. */
export function setCssProps(el: HTMLElement | SVGElement | null | undefined, props: Readonly<Record<string, string>>): void {
  if (!el) return
  for (const [name, value] of Object.entries(props)) el.style.setProperty(name, value)
}
