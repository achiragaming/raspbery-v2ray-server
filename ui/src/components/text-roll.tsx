import type { CSSProperties } from "react"

/** Letters that roll away and come back when the link around them is pointed at. Adapted from Skiper UI (skiper58) by @gurvinder-singh02, gxuri.me. */
export function TextRoll({ children }: { children: string }) {
  const middle = (children.length - 1) / 2
  const letters = [...children].map((l, i) => (
    <span key={i} style={{ "--l": Math.abs(i - middle) } as CSSProperties}>
      {l}
    </span>
  ))
  return (
    <span className="text-roll">
      <span className="sr-only">{children}</span>
      <span aria-hidden>{letters}</span>
      <span aria-hidden>{letters}</span>
    </span>
  )
}
