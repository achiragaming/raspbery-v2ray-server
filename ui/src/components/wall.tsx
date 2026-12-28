import { useEffect, useRef, type ReactNode } from "react"
import { clamp, isCalm } from "@/lib/motion"
import { cn } from "@/lib/utils"

const [WIDE, HIGH, GAP] = [272, 352, 16]

/** A wall that is larger than the screen. Drag it, throw it, or scroll over it. What is in the middle stands closer. */
export function Wall({
  label,
  items,
  className,
}: {
  label: string
  items: { key: string; content: ReactNode }[]
  className?: string
}) {
  const view = useRef<HTMLDivElement>(null)
  const board = useRef<HTMLUListElement>(null)
  const columns = Math.max(2, Math.ceil(Math.sqrt(items.length * 1.7)))
  const rows = Math.ceil(items.length / columns)
  const [w, h] = [columns * (WIDE + GAP) - GAP, rows * (HIGH + GAP) - GAP]

  useEffect(() => {
    const [box, list] = [view.current!, board.current!]
    const calm = isCalm()
    const at = { x: NaN, y: NaN }
    const pace = { x: 0, y: 0 }
    let held: { x: number; y: number; time: number } | null = null
    let moved = 0
    let frame = 0
    const range = (all: number, own: number) =>
      own + 48 < all ? [(all - own) / 2, (all - own) / 2] : [all - own - 24, 24]
    const put = () => {
      const [bw, bh] = [box.clientWidth, box.clientHeight]
      const [xs, ys] = [range(bw, w), range(bh, h)]
      if (Number.isNaN(at.x)) {
        at.x = xs[0] === xs[1] ? xs[0] : (xs[0] + xs[1]) / 2
        at.y = ys[1]
      }
      at.x = clamp(at.x, xs[0], xs[1])
      at.y = clamp(at.y, ys[0], ys[1])
      list.style.transform = `translate3d(${at.x}px, ${at.y}px, 0)`
      for (const [i, tile] of [...list.children].entries()) {
        const x = at.x + (i % columns) * (WIDE + GAP) + WIDE / 2
        const y = at.y + Math.floor(i / columns) * (HIGH + GAP) + HIGH / 2
        const off = Math.hypot((x - bw / 2) / bw, (y - bh / 2) / bh)
        const near = clamp(1.12 - off * 0.5, 0, 1)
        ;(tile as HTMLElement).style.transform = `scale(${0.8 + near * 0.2})`
        ;(tile as HTMLElement).style.opacity = String(0.3 + near * 0.7)
      }
    }
    const glide = () => {
      pace.x *= 0.94
      pace.y *= 0.94
      at.x += pace.x
      at.y += pace.y
      put()
      if (Math.hypot(pace.x, pace.y) > 0.15)
        frame = requestAnimationFrame(glide)
    }
    const press = (e: PointerEvent) => {
      if (e.button) return
      cancelAnimationFrame(frame)
      held = { x: e.clientX, y: e.clientY, time: e.timeStamp }
      moved = 0
    }
    const drag = (e: PointerEvent) => {
      if (!held) return
      const [x, y] = [e.clientX - held.x, e.clientY - held.y]
      moved += Math.hypot(x, y)
      if (moved < 6) return
      if (!box.hasPointerCapture(e.pointerId))
        box.setPointerCapture(e.pointerId)
      box.dataset.held = ""
      const time = Math.max(1, e.timeStamp - held.time)
      pace.x = (x / time) * 16
      pace.y = (y / time) * 16
      at.x += x
      at.y += y
      held = { x: e.clientX, y: e.clientY, time: e.timeStamp }
      put()
    }
    const drop = () => {
      if (held && moved >= 6 && !calm) frame = requestAnimationFrame(glide)
      held = null
      delete box.dataset.held
    }
    // The end of a drag is no click.
    const click = (e: MouseEvent) => {
      if (moved < 6) return
      e.preventDefault()
      e.stopPropagation()
      moved = 0
    }
    const wheel = (e: WheelEvent) => {
      const before = { ...at }
      cancelAnimationFrame(frame)
      at.x -= e.shiftKey ? e.deltaY : e.deltaX
      at.y -= e.shiftKey ? 0 : e.deltaY
      put()
      // At its end, the page scrolls on.
      if (at.x !== before.x || at.y !== before.y) e.preventDefault()
    }
    // Moving with the keyboard brings what is chosen into view.
    const focus = (e: FocusEvent) => {
      const tile = (e.target as Element).closest("li")
      const i = [...list.children].indexOf(tile!)
      if (i < 0 || held) return
      at.x = box.clientWidth / 2 - (i % columns) * (WIDE + GAP) - WIDE / 2
      at.y =
        box.clientHeight / 2 - Math.floor(i / columns) * (HIGH + GAP) - HIGH / 2
      box.scrollTo(0, 0)
      put()
    }
    const size = new ResizeObserver(put)
    size.observe(box)
    box.addEventListener("pointerdown", press)
    box.addEventListener("pointermove", drag)
    box.addEventListener("pointerup", drop)
    box.addEventListener("pointercancel", drop)
    box.addEventListener("click", click, true)
    box.addEventListener("wheel", wheel, { passive: false })
    box.addEventListener("focusin", focus)
    return () => {
      size.disconnect()
      cancelAnimationFrame(frame)
      box.removeEventListener("pointerdown", press)
      box.removeEventListener("pointermove", drag)
      box.removeEventListener("pointerup", drop)
      box.removeEventListener("pointercancel", drop)
      box.removeEventListener("click", click, true)
      box.removeEventListener("wheel", wheel)
      box.removeEventListener("focusin", focus)
    }
  }, [columns, w, h])
  return (
    <div
      ref={view}
      className={cn(
        "relative cursor-grab touch-none overflow-hidden rounded-[2rem] border bg-foreground/[0.02] select-none data-held:cursor-grabbing",
        className
      )}
    >
      <ul
        ref={board}
        aria-label={label}
        className="absolute top-0 left-0 grid"
        style={{
          gridTemplateColumns: `repeat(${columns}, ${WIDE}px)`,
          gridAutoRows: HIGH,
          gap: GAP,
        }}
      >
        {items.map(({ key, content }) => (
          <li key={key} className="transition-opacity duration-300">
            {content}
          </li>
        ))}
      </ul>
    </div>
  )
}
