import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from "react"
import { ArrowLeftIcon, ArrowRightIcon } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { isCalm } from "@/lib/motion"
import { cn } from "@/lib/utils"

const STAY = 5000

/** How far from the middle, going the shorter way around. */
function place(i: number, active: number, all: number) {
  const n = (i - active + all) % all
  return n > Math.floor(all / 2) ? n - all : n
}

/** Cards standing around you. Drag, swipe, use the arrow keys or click one to turn. It turns by itself until someone does. */
export function Carousel({
  label,
  cards,
}: {
  label: string
  cards: { key: string; name: string; card: ReactNode }[]
}) {
  const [active, setActive] = useState(0)
  const [own, setOwn] = useState(true)
  const from = useRef<{ x: number; y: number } | null>(null)
  const box = useRef<HTMLElement>(null)
  const all = cards.length
  const at = Math.min(active, all - 1)
  const turn = (by: number) => {
    setOwn(false)
    setActive((at + by + all) % all)
  }

  useEffect(() => {
    if (!own || all < 2 || isCalm()) return
    const timer = setInterval(() => {
      const node = box.current!
      const { top, bottom } = node.getBoundingClientRect()
      const seen = top < innerHeight * 0.7 && bottom > innerHeight * 0.3
      if (seen && !document.hidden && !node.matches(":hover, :focus-within"))
        setActive((n) => (n + 1) % all)
    }, STAY)
    return () => clearInterval(timer)
  }, [own, all])

  const lift = (e: PointerEvent) => {
    const start = from.current
    from.current = null
    if (!start) return
    const [x, y] = [e.clientX - start.x, e.clientY - start.y]
    if (Math.abs(x) > 45 && Math.abs(x) > Math.abs(y)) turn(x > 0 ? -1 : 1)
  }
  return (
    <section
      ref={box}
      aria-roledescription="carousel"
      aria-label={label}
      className="grid touch-pan-y grid-cols-1 gap-6 overflow-hidden py-3"
      onPointerDown={(e) => {
        if (!(e.target as Element).closest("[role=combobox], [role=menuitem]"))
          from.current = { x: e.clientX, y: e.clientY }
      }}
      onPointerUp={lift}
      onPointerCancel={() => (from.current = null)}
      onKeyDown={(e) => {
        const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
        if (by && !(e.target as Element).closest("[role=combobox]")) turn(by)
      }}
    >
      <ul className="relative mx-auto h-96 w-76 select-none [perspective:1500px] transform-3d">
        {cards.map(({ key, name, card }, i) => {
          const p = place(i, at, all)
          const far = Math.abs(p)
          const seen = far <= Math.min(4, Math.max(1, Math.ceil(all / 2) - 1))
          return (
            <li
              key={key}
              aria-hidden={far > 0}
              className={cn(
                "absolute inset-0 transition-[transform,opacity,filter,visibility] duration-900 ease-fluid",
                !seen && "invisible"
              )}
              style={
                {
                  transform: `translateX(${p * 94}%) translateZ(${far * -130}px) rotateY(${Math.max(-3, Math.min(3, p)) * -17}deg)`,
                  zIndex: 20 - far,
                  opacity: seen && far < 4 ? 1 : 0,
                } as CSSProperties
              }
            >
              <div inert={far > 0} className="size-full [&>*]:size-full">
                {card}
              </div>
              {/* Into the dark, instead of see-through. */}
              <span
                aria-hidden
                className="pointer-events-none absolute inset-0 z-30 rounded-[1.75rem] bg-background transition-opacity duration-900 ease-fluid"
                style={{ opacity: [0, 0.4, 0.68, 0.86, 1][far] ?? 1 }}
              />
              {far > 0 && (
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={name}
                  className="absolute inset-0 z-30"
                  onClick={() => turn(p)}
                />
              )}
            </li>
          )
        })}
      </ul>
      <div className="flex items-center justify-center gap-4">
        <Button
          variant="secondary"
          size="icon"
          aria-label="Previous"
          disabled={all < 2}
          onClick={() => turn(-1)}
        >
          <ArrowLeftIcon />
        </Button>
        <span className="flex min-w-24 justify-center gap-1.5" aria-hidden>
          {cards.map(({ key }, i) => (
            <span
              key={key}
              className={cn(
                "h-1.5 rounded-full transition-[width,background-color] duration-700 ease-fluid",
                i === at ? "w-7 bg-lime" : "w-1.5 bg-foreground/20"
              )}
            />
          ))}
        </span>
        <Button
          variant="secondary"
          size="icon"
          aria-label="Next"
          disabled={all < 2}
          onClick={() => turn(1)}
        >
          <ArrowRightIcon />
        </Button>
      </div>
    </section>
  )
}
