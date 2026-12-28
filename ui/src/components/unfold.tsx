import { useState, type ReactNode } from "react"
import { Art } from "@/components/art"
import { Dot } from "@/components/panel"
import { cn } from "@/lib/utils"

export type Fold = {
  title: string
  value: ReactNode
  ok: boolean | null
  art: string
  facts: [label: string, value: ReactNode][]
  actions: ReactNode
}

/** A few things side by side. The chosen one opens and shows more, the others make room. */
export function Unfold({ folds, first }: { folds: Fold[]; first: number }) {
  const [picked, setOpen] = useState<number>()
  const open = picked ?? first
  return (
    <ul className="flex gap-3 max-lg:flex-col lg:h-[max(26rem,calc(100dvh-14rem))] lg:max-h-140">
      {folds.map((f, i) => {
        const on = i === open
        return (
          <li
            key={f.title}
            className={cn(
              "group/fold relative isolate min-w-0 overflow-hidden rounded-[1.75rem] border bg-card transition-[flex-grow,height,background-color] duration-700 ease-fluid max-lg:h-20 lg:flex-[1_1_0px]",
              on && "max-lg:h-142 lg:flex-[3.4_1_0px]"
            )}
          >
            <button
              type="button"
              aria-expanded={on}
              aria-label={f.title}
              tabIndex={on ? -1 : 0}
              onClick={() => setOpen(i)}
              className={cn(
                "absolute inset-0 z-10 rounded-[inherit] outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--ring)]",
                on && "pointer-events-none"
              )}
            />
            <Art
              name={f.art}
              width={420}
              className={cn(
                "absolute -z-10 size-68 object-contain transition-[opacity,translate,scale] duration-700 ease-fluid max-lg:right-1/2 max-lg:bottom-2 max-lg:size-52 max-lg:translate-x-1/2 lg:right-4 lg:bottom-4 xl:size-88",
                on
                  ? "opacity-100"
                  : "opacity-0 max-lg:translate-y-10 lg:right-1/2 lg:bottom-28 lg:translate-x-1/2 lg:scale-60 lg:opacity-60 lg:group-hover/fold:opacity-90"
              )}
            />
            <div className="absolute inset-x-6 top-0 flex h-20 items-center gap-3 lg:top-auto lg:bottom-4 lg:h-14">
              <Dot ok={f.ok} />
              <span className="grid min-w-0 flex-1 text-sm">
                <span
                  className={cn(
                    "col-start-1 row-start-1 flex min-w-0 gap-3 transition-opacity duration-300 max-lg:justify-between",
                    on && "opacity-0"
                  )}
                >
                  <span className="truncate font-medium">{f.title}</span>
                  <span className="shrink-0 text-muted-foreground">
                    {f.value}
                  </span>
                </span>
                <span
                  className={cn(
                    "col-start-1 row-start-1 text-muted-foreground transition-opacity duration-300",
                    !on && "opacity-0"
                  )}
                  aria-hidden={!on}
                >
                  {f.value}
                </span>
              </span>
            </div>
            <div
              inert={!on}
              className={cn(
                "absolute inset-x-6 top-20 grid gap-5 transition-[opacity,translate] duration-500 ease-fluid lg:top-7 lg:right-auto lg:w-68",
                on ? "delay-200" : "translate-y-3 opacity-0 duration-150"
              )}
            >
              <span className="truncate font-display text-5xl leading-[1.15] font-semibold tracking-[-0.03em]">
                {f.title}
              </span>
              <dl className="grid gap-2.5 text-sm">
                {f.facts.map(([label, value]) => (
                  <div
                    key={label}
                    className="flex h-5 items-center justify-between gap-4"
                  >
                    <dt className="shrink-0 text-muted-foreground">{label}</dt>
                    <dd className="min-w-0 truncate font-medium tabular-nums">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
              <div className="flex flex-wrap gap-2">{f.actions}</div>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
