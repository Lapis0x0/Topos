import { useEffect, useRef, useState } from 'react'
import { motion } from '@topos/ui'

/** A number that runs to its new value, so that what an index gains can be followed. */
export function RollingNumber({ value, digits = 0 }: { value: number; digits?: number }) {
  const [shown, setShown] = useState(value)
  const from = useRef(value)
  useEffect(() => {
    const start = from.current
    from.current = value
    const { enter, rise } = motion('panel')
    const still = start === value || rise === 0
    const began = performance.now()
    let frame = requestAnimationFrame(function run(now) {
      const t = still ? 1 : Math.min(1, Math.max(0, now - began) / enter)
      setShown(start + (value - start) * (1 - (1 - t) ** 5))
      if (t < 1) frame = requestAnimationFrame(run)
    })
    return () => cancelAnimationFrame(frame)
  }, [value])
  return shown.toFixed(digits)
}
