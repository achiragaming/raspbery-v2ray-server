import { Link } from "@tanstack/react-router"
import { useEffect, useRef, type ReactNode } from "react"
import { room } from "@/components/panel"
import { TextRoll } from "@/components/text-roll"
import { isCalm } from "@/lib/motion"
import { SECTIONS } from "@/lib/nav"
import { cn } from "@/lib/utils"

/** The end of a page: northern lights, a light that follows the pointer, and one thing said in large letters. */
export function Aurora({
  above,
  title,
  children,
}: {
  above: ReactNode
  title: ReactNode
  children?: ReactNode
}) {
  const card = useRef<HTMLElement>(null)
  useEffect(() => {
    if (isCalm()) return
    const move = (e: PointerEvent) => {
      const { left, top, width, height } = card.current!.getBoundingClientRect()
      if (e.clientY < top - 200) return
      const at = (n: number) => `${Math.max(0, Math.min(100, n * 100))}%`
      card.current!.style.setProperty("--x", at((e.clientX - left) / width))
      card.current!.style.setProperty("--y", at((e.clientY - top) / height))
    }
    addEventListener("pointermove", move, { passive: true })
    return () => removeEventListener("pointermove", move)
  }, [])
  return (
    <footer className={room}>
      <section
        ref={card}
        className="aurora relative isolate flex min-h-104 flex-col justify-between gap-10 overflow-hidden rounded-[2.5rem] border p-7 sm:p-10"
      >
        <div className="grid gap-3">
          <span className="text-sm text-muted-foreground">{above}</span>
          <h2 className="font-display text-[clamp(2.75rem,7vw,7rem)] leading-[0.95] font-semibold tracking-[-0.045em] text-balance">
            {title}
          </h2>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="flex flex-wrap items-center gap-2">{children}</div>
          <nav
            aria-label="Pages"
            className="flex flex-wrap gap-x-7 gap-y-2 text-lg font-medium"
          >
            {SECTIONS.map((s) => (
              <Link
                key={s.to}
                to={s.to}
                className={cn("roll-over outline-none focus-visible:underline")}
              >
                <TextRoll>{s.label}</TextRoll>
              </Link>
            ))}
          </nav>
        </div>
      </section>
    </footer>
  )
}
