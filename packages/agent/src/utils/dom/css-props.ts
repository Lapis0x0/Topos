/** Set style properties and custom properties of an element; `''` takes one away. */
export function setCssProps(element: HTMLElement | SVGElement, props: Record<string, string>): void {
  for (const [name, value] of Object.entries(props)) {
    element.style.setProperty(name.startsWith('--') ? name : name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`), value)
  }
}
