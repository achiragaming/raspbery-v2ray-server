import { useLayoutEffect, useRef } from "react"
import { cn } from "@/lib/utils"

const useLayout = import.meta.env.SSR ? () => {} : useLayoutEffect

/** Lies under the element that matches `on` in the same box, and glides along when another one does. */
export function Glide({ on, className }: { on: string; className?: string }) {
  const node = useRef<HTMLSpanElement>(null)
  useLayout(() => {
    const me = node.current!
    const box = me.parentElement!
    const place = () => {
      const to = box.querySelector<HTMLElement>(on)
      me.style.setProperty("--glide-o", to ? "1" : "0")
      if (!to) return me.classList.remove("glide-ready")
      let [x, y] = [0, 0]
      for (
        let at: HTMLElement | null = to;
        at && at !== box;
        at = at.offsetParent as HTMLElement | null
      ) {
        x += at.offsetLeft
        y += at.offsetTop
      }
      me.style.setProperty("--glide-x", `${x}px`)
      me.style.setProperty("--glide-y", `${y}px`)
      me.style.setProperty("--glide-w", `${to.offsetWidth}px`)
      me.style.setProperty("--glide-h", `${to.offsetHeight}px`)
      if (me.classList.contains("glide-ready")) return
      // The first place is where it starts, not where it comes from.
      void me.offsetWidth
      me.classList.add("glide-ready")
    }
    place()
    const changes = new MutationObserver((all) => {
      if (all.some((m) => m.target !== me)) place()
    })
    changes.observe(box, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        "aria-pressed",
        "aria-selected",
        "aria-checked",
        "data-status",
        "data-highlighted",
      ],
    })
    const size = new ResizeObserver(place)
    size.observe(box)
    return () => {
      changes.disconnect()
      size.disconnect()
    }
  }, [on])
  return <span ref={node} aria-hidden className={cn("glide", className)} />
}
