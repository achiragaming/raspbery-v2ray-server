import { useEffect, useRef, type CSSProperties, type ReactNode } from "react"
import { Art } from "@/components/art"
import { Dot } from "@/components/panel"
import { clamp, isCalm, onScroll } from "@/lib/motion"

export type Sheaf = {
  title: string
  value: ReactNode
  ok: boolean | null
  art: string
  facts: [label: string, value: ReactNode][]
  actions: ReactNode
}

/** Large cards that lay themselves on top of each other while you scroll. After the sticky cards of Skiper UI (skiper17, skiper34) by @gurvinder-singh02, gxuri.me. */
export function Stack({ cards }: { cards: Sheaf[] }) {
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    const node = list.current!
    if (isCalm()) return
    return onScroll(node, () => {
      const rows = [...node.children] as HTMLElement[]
      const tops = rows.map((r) => r.getBoundingClientRect().top)
      rows.forEach((row, i) => {
        // How far each of the ones after it has come over it.
        const over = tops
          .slice(i + 1)
          .reduce(
            (n, top) =>
              n + clamp(1 - (top - tops[i] - 16) / row.offsetHeight, 0, 1),
            0
          )
        row.style.setProperty("--over", over.toFixed(3))
      })
    })
  }, [])
  return (
    <ul ref={list} className="grid grid-cols-1 gap-6">
      {cards.map((c, i) => (
        <li
          key={c.title}
          className="sticky h-120 lg:h-104"
          style={{ top: `calc(5.5rem + ${i}rem)` } as CSSProperties}
        >
          <article
            className="relative isolate flex size-full origin-top overflow-hidden rounded-[2rem] border bg-card p-6 will-change-transform sm:p-9"
            style={{
              transform:
                "scale(calc(1 - var(--over, 0) * 0.035)) rotate(calc(var(--over, 0) * -0.35deg))",
              filter: "brightness(calc(1 - var(--over, 0) * 0.12))",
            }}
          >
            <div className="absolute inset-0 -z-20 bg-[radial-gradient(60%_90%_at_85%_60%,color-mix(in_srgb,var(--smoke-near)_38%,transparent),transparent)]" />
            <Art
              name={c.art}
              width={520}
              className="absolute -z-10 size-60 object-contain max-lg:right-1/2 max-lg:bottom-2 max-lg:translate-x-1/2 lg:top-1/2 lg:right-[6%] lg:size-112 lg:-translate-y-1/2"
            />
            <div className="flex w-full flex-col lg:max-w-xl">
              <span className="flex items-center gap-3 text-sm text-muted-foreground">
                <Dot ok={c.ok} live={!!c.ok} />
                <span data-known>{c.title}</span>
              </span>
              <span className="mt-1 truncate font-display text-5xl leading-[1.1] font-semibold tracking-[-0.035em] sm:text-7xl">
                {c.value}
              </span>
              <dl className="mt-auto grid grid-cols-2 gap-x-6 gap-y-3 text-sm max-lg:mt-6 sm:grid-cols-4 lg:mb-7">
                {c.facts.map(([label, value]) => (
                  <div key={label} className="grid min-w-0 gap-0.5">
                    <dt className="text-[13px] text-muted-foreground">
                      {label}
                    </dt>
                    <dd className="truncate font-medium tabular-nums">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
              <div className="flex flex-wrap gap-2 max-lg:mt-5">
                {c.actions}
              </div>
            </div>
          </article>
        </li>
      ))}
    </ul>
  )
}
