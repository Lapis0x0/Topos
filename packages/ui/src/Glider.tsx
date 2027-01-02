import { useLayoutEffect, useRef } from 'react'

/**
 * The mark behind the chosen one of several side by side. It slides to the
 * next one chosen and follows when they change size. Put it first in a
 * positioned group whose chosen child has `aria-checked="true"`; `watch` is
 * what the group shows.
 */
export function Glider({ watch }: { watch: string }) {
  const track = useRef<HTMLSpanElement>(null)
  const placed = useRef(false)
  useLayoutEffect(() => {
    const mark = track.current!.firstElementChild as HTMLElement
    const group = track.current!.parentElement!
    const place = () => {
      const chosen = group.querySelector<HTMLElement>(':scope > [aria-checked="true"]')
      // nothing chosen, or not on screen: it has no place to slide from either
      if (!chosen?.offsetWidth) {
        placed.current = false
        mark.style.width = '0'
        return
      }
      if (!placed.current) mark.style.transition = 'none'
      mark.style.width = `${chosen.offsetWidth}px`
      mark.style.height = `${chosen.offsetHeight}px`
      mark.style.transform = `translate3d(${chosen.offsetLeft}px, ${chosen.offsetTop}px, 0)`
      if (placed.current) return
      placed.current = true
      // drawn at its first place before it may move again
      mark.getBoundingClientRect()
      mark.style.transition = ''
    }
    place()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(place)
    for (const option of [group, ...group.children]) if (option !== track.current) observer.observe(option)
    return () => observer.disconnect()
  }, [watch])
  return (
    <span ref={track} className="topos-glider-track" aria-hidden="true">
      <span className="topos-glider" />
    </span>
  )
}
