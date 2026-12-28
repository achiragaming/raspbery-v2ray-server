import { Link } from "@tanstack/react-router"
import { useState, type ReactNode } from "react"
import { Art } from "@/components/art"
import { ArrowUpRightIcon } from "@/components/icons"
import { Dot } from "@/components/panel"
import { cn } from "@/lib/utils"

export type Slide = {
  to: string
  title: string
  detail?: ReactNode
  ok?: boolean | null
  art: string
}

/** A list of places, with a picture of the one you point at. The pictures hang below each other and slide past. */
export function Slides({ slides }: { slides: Slide[] }) {
  const [at, setAt] = useState(0)
  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <ul className="overflow-hidden rounded-[2rem] border bg-card">
        {slides.map((s, i) => (
          <li key={s.to} className="relative not-last:border-b">
            <Link
              to={s.to}
              onPointerEnter={() => setAt(i)}
              onFocus={() => setAt(i)}
              className={cn(
                "group/tile flex h-21 items-center gap-5 px-6 transition-[padding,background-color] duration-700 ease-fluid outline-none sm:px-8",
                i === at && "bg-foreground/[0.04] sm:pl-11"
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "absolute top-1/2 left-0 w-1 -translate-y-1/2 rounded-r-full bg-lime transition-[height] duration-700 ease-fluid",
                  i === at ? "h-full" : "h-0"
                )}
              />
              <span
                className={cn(
                  "min-w-0 flex-1 truncate font-display text-2xl font-semibold tracking-tight transition-opacity duration-500 sm:text-3xl",
                  i !== at && "lg:opacity-50"
                )}
                data-known
              >
                {s.title}
              </span>
              <span className="flex min-w-0 items-center gap-2.5 text-sm text-muted-foreground tabular-nums">
                {s.ok !== undefined && <Dot ok={s.ok} />}
                <span className="truncate">{s.detail}</span>
              </span>
              <ArrowUpRightIcon className="size-4 shrink-0 text-muted-foreground transition-[rotate,color] duration-500 ease-fluid group-hover/tile:rotate-45 group-hover/tile:text-foreground" />
            </Link>
          </li>
        ))}
      </ul>
      <div
        aria-hidden
        className="relative overflow-hidden rounded-[2rem] border bg-card max-lg:hidden"
      >
        <div className="absolute inset-0 bg-[radial-gradient(70%_60%_at_50%_55%,color-mix(in_srgb,var(--smoke-near)_60%,transparent),transparent)]" />
        <div
          className="absolute inset-0 transition-transform duration-720 ease-[cubic-bezier(0.76,0,0.24,1)]"
          style={{ transform: `translate3d(0, ${at * -100}%, 0)` }}
        >
          {slides.map((s) => (
            <div key={s.to} className="grid size-full place-items-center">
              <Art
                name={s.art}
                width={460}
                eager
                className="size-[min(72%,28rem)] object-contain"
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
