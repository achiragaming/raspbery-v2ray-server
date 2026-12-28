import { useEffect, useRef, useState } from "react"

const TIME = 700

/** A number that runs to its new value instead of jumping there. */
export function Rolling({
  value,
  format,
}: {
  value: number
  format: (n: number) => string
}) {
  const node = useRef<HTMLSpanElement>(null)
  const shown = useRef(value)
  // Never changes for React, which leaves the text to the animation.
  const [first] = useState(() => format(value))
  useEffect(() => {
    const from = shown.current
    const start = performance.now()
    let frame = 0
    const step = (now: number) => {
      const part = Math.min(1, (now - start) / TIME)
      shown.current = from + (value - from) * (1 - (1 - part) ** 3)
      node.current!.textContent = format(shown.current)
      if (part < 1) frame = requestAnimationFrame(step)
    }
    if (
      from === value ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      shown.current = value
      node.current!.textContent = format(value)
    } else frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [value, format])
  return <span ref={node}>{first}</span>
}
