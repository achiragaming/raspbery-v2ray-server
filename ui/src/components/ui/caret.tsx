import { useEffect, useRef, type RefObject } from "react"

type Field = HTMLInputElement | HTMLTextAreaElement
type Spot = { x: number; y: number; h: number }

/** The browser tells where the caret is only for these. */
const KNOWN = ["text", "search", "url", "tel", "password", "textarea"]
const [STIFF, DAMP, MASS] = [520, 32, 0.5]
const still = import.meta.env.SSR
  ? { matches: true }
  : matchMedia("(prefers-reduced-motion: reduce)")
const COPIED = [
  "fontStyle",
  "fontWeight",
  "fontSize",
  "fontFamily",
  "lineHeight",
  "letterSpacing",
  "textTransform",
  "tabSize",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
] as const

let pen: CanvasRenderingContext2D | null = null
let mirror: HTMLDivElement | null = null

function widthOf(text: string, css: CSSStyleDeclaration) {
  pen ??= document.createElement("canvas").getContext("2d")!
  pen.font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`
  pen.letterSpacing = css.letterSpacing === "normal" ? "0px" : css.letterSpacing
  return pen.measureText(text).width
}

/** Where the text before the caret ends, from the field's own corner. */
function spotOf(field: Field, at: number): Spot {
  const css = getComputedStyle(field)
  const size = parseFloat(css.fontSize)
  if (field instanceof HTMLInputElement) {
    const dot = navigator.userAgent.includes("Firefox") ? "●" : "•"
    const before =
      field.type === "password" ? dot.repeat(at) : field.value.slice(0, at)
    const h = size * 1.25
    return {
      x: parseFloat(css.paddingLeft) + widthOf(before, css) - field.scrollLeft,
      y: (field.clientHeight - h) / 2,
      h,
    }
  }
  // Lines break in ways only the browser knows, so a copy of the field tells.
  if (!mirror) {
    mirror = document.createElement("div")
    mirror.setAttribute("aria-hidden", "true")
    Object.assign(mirror.style, {
      position: "fixed",
      top: "0",
      left: "-9999px",
      visibility: "hidden",
      whiteSpace: "pre-wrap",
      overflowWrap: "break-word",
      boxSizing: "border-box",
    })
    document.body.append(mirror)
  }
  for (const key of COPIED) mirror.style[key] = css[key]
  mirror.style.width = `${field.clientWidth}px`
  const end = document.createElement("span")
  end.textContent = field.value.slice(at) || "."
  mirror.replaceChildren(field.value.slice(0, at), end)
  const line = parseFloat(css.lineHeight) || size * 1.5
  const h = size * 1.25
  return {
    x: end.offsetLeft - field.scrollLeft,
    y: end.offsetTop - field.scrollTop + (line - h) / 2,
    h,
  }
}

/** A caret that springs to where the text goes. Without it, or while something is selected, the browser's own is there. */
export function Caret({ field }: { field: RefObject<Field | null> }) {
  const node = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const input = field.current!
    const me = node.current!
    let [frame, idle, before] = [0, 0, 0]
    let [composing, shown] = [false, false]
    let now = { x: 0, y: 0, vx: 0, vy: 0 }
    let to: Spot = { x: 0, y: 0, h: 0 }

    const paint = () => {
      me.style.transform = `translate(${input.offsetLeft + now.x - 1}px, ${input.offsetTop + now.y}px)`
      me.style.height = `${to.h}px`
    }
    const step = (clock: number) => {
      let left = Math.min(0.05, (clock - before) / 1000)
      before = clock
      while (left > 0) {
        const t = Math.min(left, 0.004)
        left -= t
        now.vx += ((STIFF * (to.x - now.x) - DAMP * now.vx) / MASS) * t
        now.vy += ((STIFF * (to.y - now.y) - DAMP * now.vy) / MASS) * t
        now.x += now.vx * t
        now.y += now.vy * t
      }
      const far =
        Math.abs(to.x - now.x) +
        Math.abs(to.y - now.y) +
        (Math.abs(now.vx) + Math.abs(now.vy)) / 100
      if (far < 0.1) now = { x: to.x, y: to.y, vx: 0, vy: 0 }
      paint()
      frame = far < 0.1 ? 0 : requestAnimationFrame(step)
    }
    const hide = () => {
      shown = false
      delete me.dataset.on
      input.style.caretColor = ""
    }
    const update = () => {
      if (
        document.activeElement !== input ||
        composing ||
        input.readOnly ||
        !KNOWN.includes(input.type) ||
        input.selectionStart === null ||
        input.selectionStart !== input.selectionEnd
      )
        return hide()
      const next = spotOf(input, input.selectionStart)
      const inside =
        next.x >= -1 &&
        next.x <= input.clientWidth + 1 &&
        next.y > -next.h / 2 &&
        next.y < input.clientHeight - next.h / 2
      if (!inside) return hide()
      const moved = next.x !== to.x || next.y !== to.y
      to = next
      input.style.caretColor = "transparent"
      if (!shown || still.matches) {
        now = { x: to.x, y: to.y, vx: 0, vy: 0 }
        shown = true
        paint()
      } else if (moved && !frame) {
        before = performance.now()
        frame = requestAnimationFrame(step)
      }
      me.dataset.on = ""
      delete me.dataset.idle
      clearTimeout(idle)
      idle = window.setTimeout(() => (me.dataset.idle = ""), 500)
    }
    // The field scrolls and React writes its value only after the event.
    const soon = () => requestAnimationFrame(update)
    const compose = (e: Event) => {
      composing = e.type === "compositionstart"
      update()
    }
    const size = new ResizeObserver(update)
    size.observe(input)
    document.addEventListener("selectionchange", soon)
    for (const e of ["focus", "input", "keydown", "pointerup"])
      input.addEventListener(e, soon)
    input.addEventListener("blur", hide)
    input.addEventListener("scroll", update)
    input.addEventListener("compositionstart", compose)
    input.addEventListener("compositionend", compose)
    soon()
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(idle)
      size.disconnect()
      document.removeEventListener("selectionchange", soon)
      for (const e of ["focus", "input", "keydown", "pointerup"])
        input.removeEventListener(e, soon)
      input.removeEventListener("blur", hide)
      input.removeEventListener("scroll", update)
      input.removeEventListener("compositionstart", compose)
      input.removeEventListener("compositionend", compose)
      input.style.caretColor = ""
    }
  }, [field])
  return <span ref={node} aria-hidden className="caret" />
}
