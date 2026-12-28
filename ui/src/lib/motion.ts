/** Whoever asked their device for less movement gets less. */
export const isCalm = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches

export const clamp = (n: number, low: number, high: number) =>
  Math.min(high, Math.max(low, n))

/** The part of the page that scrolls. */
export const scroller = () => document.getElementById("page")

/** Runs before every frame while the element can be seen. */
export function whileSeen(node: Element, draw: (clock: number) => void) {
  let frame = 0
  const loop = (clock: number) => {
    frame = requestAnimationFrame(loop)
    draw(clock)
  }
  const sight = new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(frame)
    if (entry.isIntersecting) frame = requestAnimationFrame(loop)
  })
  sight.observe(node)
  return () => {
    sight.disconnect()
    cancelAnimationFrame(frame)
  }
}

/** Runs once now, and again whenever the page scrolled or the element changed its size. */
export function onScroll(node: Element, look: () => void) {
  let frame = 0
  const soon = () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(look)
  }
  const page = scroller()
  const size = new ResizeObserver(soon)
  size.observe(node)
  page?.addEventListener("scroll", soon, { passive: true })
  return () => {
    cancelAnimationFrame(frame)
    size.disconnect()
    page?.removeEventListener("scroll", soon)
  }
}
