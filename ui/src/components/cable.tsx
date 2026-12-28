import { useEffect, useRef, useState } from "react"
import { clamp, isCalm, onScroll } from "@/lib/motion"

/** Down the page in wide bends, from the middle to the left, to the right and back. */
function route(w: number, h: number) {
  const stops = [0.5, 0.015, 0.985, 0.03, 0.97, 0.5]
  const step = h / (stops.length - 1)
  return stops.reduce((path, x, i) => {
    const [px, y] = [x * w, i * step]
    if (!i) return `M${px} ${y}`
    const from = stops[i - 1] * w
    return `${path}C${from} ${y - step * 0.35} ${px} ${y - step * 0.65} ${px} ${y}`
  }, "")
}

/** A cable of light that comes out of the house and follows you down the page. After "The stroke that follows the scroll progress" of Skiper UI (skiper19) by @gurvinder-singh02, gxuri.me. */
export function Cable() {
  const box = useRef<HTMLDivElement>(null)
  const line = useRef<SVGPathElement>(null)
  const glow = useRef<SVGPathElement>(null)
  const head = useRef<SVGCircleElement>(null)
  const [size, setSize] = useState([0, 0])
  useEffect(() => {
    const node = box.current!
    return onScroll(node, () => {
      const { width, height, top } = node.getBoundingClientRect()
      setSize((s) => (s[0] === width && s[1] === height ? s : [width, height]))
      const path = line.current
      if (!path || !height) return
      const part = isCalm()
        ? 1
        : clamp((innerHeight * 0.72 - top) / height, 0.02, 1)
      for (const p of [path, glow.current!])
        p.style.strokeDashoffset = String(1 - part)
      const at = path.getPointAtLength(path.getTotalLength() * part)
      head.current!.setAttribute("cx", String(at.x))
      head.current!.setAttribute("cy", String(at.y))
    })
  }, [size])
  const d = route(size[0], size[1])
  return (
    <div
      ref={box}
      aria-hidden
      data-chart=""
      className="absolute inset-0 -z-10 max-md:hidden"
    >
      <svg className="size-full overflow-visible" fill="none">
        <path d={d} stroke="var(--border)" strokeWidth="2" />
        <path
          ref={glow}
          d={d}
          pathLength={1}
          strokeDasharray="1"
          strokeDashoffset="1"
          stroke="var(--lime)"
          strokeWidth="14"
          opacity="0.12"
        />
        <path
          ref={line}
          d={d}
          pathLength={1}
          strokeDasharray="1"
          strokeDashoffset="1"
          stroke="var(--lime)"
          strokeWidth="3"
        />
        <circle ref={head} r="6" fill="var(--lime)" cx="-20" />
      </svg>
    </div>
  )
}
