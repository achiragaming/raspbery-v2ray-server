import { useContext } from "react"
import { Sampling } from "@/lib/query"

const DIGITS = "0123456789".split("")

/** A figure whose digits roll to their next value. Every digit takes the same room. */
export function Rolling({
  value,
  format,
}: {
  value: number
  format: (n: number) => string
}) {
  const text = format(value)
  if (useContext(Sampling)) return <span>{text}</span>
  const signs = [...text]
  return (
    <span className="roll">
      <span className="sr-only">{text}</span>
      {signs.map((sign, i) => {
        // Counted from the right, so that ones stay ones when a digit joins.
        const key = signs.length - i
        return sign >= "0" && sign <= "9" ? (
          <span
            key={key}
            aria-hidden
            className="roll-digit"
            style={{ "--n": sign } as React.CSSProperties}
          >
            <span>
              {DIGITS.map((d) => (
                <span key={d}>{d}</span>
              ))}
            </span>
          </span>
        ) : (
          <span key={key} aria-hidden className="whitespace-pre">
            {sign}
          </span>
        )
      })}
    </span>
  )
}
