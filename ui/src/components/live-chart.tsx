import { useEffect, useRef } from "react"
import { DOWN, Key, UP } from "@/components/charts"
import { mbps } from "@/lib/format"
import { cn } from "@/lib/utils"

/** When, in milliseconds, and the bytes in that second. */
export type Sample = [time: number, down: number, up: number]

const SPAN = 100_000
/** Behind by this much more than the time between two answers, the next point is there before it is due. */
const SPARE = 1_300
const GAP = 3_500
const TICKS = [90, 60, 30, 0]
const SERIES = [
  { ...DOWN, at: 1 },
  { ...UP, at: 2 },
] as const
const still = import.meta.env.SSR
  ? { matches: true }
  : matchMedia("(prefers-reduced-motion: reduce)")

function roundUp(top: number) {
  const size = 10 ** Math.floor(Math.log10(top / 4))
  return [1, 2, 2.5, 5, 10].map((n) => n * size * 4).find((n) => n >= top)!
}

/** Slopes that never make the curve go past its points. */
function slopes(y: number[], x: number[]) {
  const d = y.slice(1).map((v, i) => (v - y[i]) / (x[i + 1] - x[i] || 1))
  return y.map((_, i) => {
    const [a, b] = [d[i - 1] ?? 0, d[i] ?? 0]
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b)
  })
}

function curve(path: Path2D, x: number[], y: number[]) {
  const m = slopes(y, x)
  for (let i = 1; i < x.length; i++) {
    const third = (x[i] - x[i - 1]) / 3
    path.bezierCurveTo(
      x[i - 1] + third,
      y[i - 1] + m[i - 1] * third,
      x[i] - third,
      y[i] - m[i] * third,
      x[i],
      y[i]
    )
  }
}

function runs(data: Sample[]) {
  const out: Sample[][] = []
  data.forEach((s, i) =>
    i && s[0] - data[i - 1][0] < GAP ? out.at(-1)!.push(s) : out.push([s])
  )
  return out.filter((r) => r.length > 1)
}

/** Slanted lines inside a shape. */
function hatch(pen: CanvasRenderingContext2D, shape: Path2D, box: number[]) {
  const [left, top, right, bottom] = box
  pen.save()
  pen.clip(shape)
  pen.beginPath()
  const tall = bottom - top
  for (let x = left - tall; x < right; x += 7) {
    pen.moveTo(x, bottom)
    pen.lineTo(x + tall, top)
  }
  pen.stroke()
  pen.restore()
}

export function LiveChart({
  data,
  bare = false,
  className,
}: {
  data: Sample[]
  /** Only the curves, with the speed right now at their end. */
  bare?: boolean
  className?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const tip = useRef<HTMLDivElement>(null)
  const latest = useRef({ data, lag: Infinity, came: 0, pause: 2000 })

  useEffect(() => {
    const last = data.at(-1)
    const lag = last ? Date.now() - last[0] : Infinity
    // The freshest answer so far tells how far apart the two clocks are. A big jump means one was set.
    const { lag: known, came, pause } = latest.current
    const now = performance.now()
    latest.current = {
      data,
      came: now,
      // Streamed points come every second, asked for ones every other.
      pause: came
        ? Math.max(1000, pause + (Math.min(2500, now - came) - pause) * 0.3)
        : pause,
      lag: Math.abs(lag - known) > 10_000 ? lag : Math.min(lag, known),
    }
  }, [data])

  useEffect(() => {
    const [node, view, hint] = [box.current!, canvas.current!, tip.current!]
    const pen = view.getContext("2d")!
    const css = getComputedStyle(node)
    const values = hint.querySelectorAll("[data-value]")
    const when = hint.querySelector("[data-when]")!
    let [width, height, frame, scale, lag, before] = [0, 0, 0, 0, NaN, 0]
    let mouse: number | null = null
    const [LEFT, RIGHT, TOP, BOTTOM] = bare ? [0, 34, 44, 4] : [44, 34, 40, 28]

    const draw = (clock: number) => {
      frame = requestAnimationFrame(draw)
      const passed = clock - before
      if (!width || (still.matches && passed < 1000)) return
      before = clock
      const now = latest.current
      if (now.lag === Infinity) return
      const behind = now.lag + now.pause + SPARE
      lag =
        Number.isNaN(lag) || Math.abs(lag - behind) > 5000
          ? behind
          : lag + (behind - lag) * 0.02
      const end = Date.now() - lag
      const [w, h] = [width - LEFT - RIGHT, height - TOP - BOTTOM]
      const x = (t: number) => LEFT + w * (1 - (end - t) / SPAN)
      const seen = now.data.filter((s) => s[0] > end - SPAN - 2000)

      const top = roundUp(
        seen.reduce((m, s) => Math.max(m, mbps(s[1]), mbps(s[2])), 1) * 1.05
      )
      scale = scale ? scale + (top - scale) * Math.min(1, passed / 220) : top
      const y = (bytes: number) => TOP + h * (1 - mbps(bytes) / scale)

      const ratio = devicePixelRatio
      pen.setTransform(ratio, 0, 0, ratio, 0, 0)
      pen.clearRect(0, 0, width, height)
      pen.font = `12px ${css.fontFamily}`
      pen.fillStyle = css.getPropertyValue("--muted-foreground")
      pen.strokeStyle = css.getPropertyValue("--border")
      pen.lineWidth = 1
      pen.textBaseline = "middle"
      pen.textAlign = "right"
      for (let i = 0; i <= 4 && !bare; i++) {
        const level = Math.round(TOP + h * (1 - i / 4)) + 0.5
        pen.beginPath()
        pen.moveTo(LEFT, level)
        pen.lineTo(LEFT + w, level)
        pen.stroke()
        pen.fillText(String(+((top * i) / 4).toFixed(2)), LEFT - 10, level)
      }
      for (const s of bare ? [] : TICKS) {
        pen.textAlign = "center"
        pen.fillText(
          s ? `${s}s ago` : "Now",
          s ? x(end - s * 1000) : LEFT + w,
          height - 8
        )
      }

      pen.save()
      pen.beginPath()
      pen.rect(LEFT, 0, w, TOP + h + 1)
      pen.clip()
      for (const s of SERIES) {
        const color = css.getPropertyValue(s.color.slice(4, -1))
        for (const run of runs(seen)) {
          const xs = run.map((p) => x(p[0]))
          const ys = run.map((p) => y(p[s.at]))
          const line = new Path2D()
          line.moveTo(xs[0], ys[0])
          curve(line, xs, ys)
          const area = new Path2D(line)
          area.lineTo(xs.at(-1)!, TOP + h)
          area.lineTo(xs[0], TOP + h)
          pen.strokeStyle = pen.fillStyle = color
          if (s.at === 1) {
            pen.globalAlpha = 0.07
            pen.fill(area)
            pen.globalAlpha = 0.36
            pen.lineWidth = 1.5
            hatch(pen, area, [xs[0], TOP, xs.at(-1)!, TOP + h])
            pen.globalAlpha = 1
          }
          pen.lineWidth = s.at === 1 ? 2.25 : 1.75
          pen.stroke(line)
        }
      }
      pen.restore()

      // The speed right now stands at the end of its curve.
      const [a, b] = [
        seen.findLast((s) => s[0] <= end),
        seen.find((s) => s[0] > end),
      ]
      if (a && end - a[0] < GAP) {
        const part = b ? (end - a[0]) / (b[0] - a[0]) : 0
        const speed = a[1] + ((b ?? a)[1] - a[1]) * part
        const [px, py] = [LEFT + w, y(speed)]
        const lime = css.getPropertyValue("--lime")
        pen.strokeStyle = pen.fillStyle = lime
        pen.lineWidth = 2
        pen.beginPath()
        pen.moveTo(px, py)
        pen.lineTo(px, TOP + h)
        pen.stroke()
        pen.beginPath()
        pen.arc(px, py, 5, 0, 7)
        pen.fill()
        const label = mbps(speed).toFixed(1)
        pen.font = `600 12px ${css.fontFamily}`
        const wide = pen.measureText(label).width + 18
        const from = Math.min(px - wide / 2, width - wide)
        pen.beginPath()
        pen.roundRect(from, py - 36, wide, 24, 12)
        pen.fill()
        pen.fillStyle = css.getPropertyValue("--lime-foreground")
        pen.textAlign = "center"
        pen.fillText(label, from + wide / 2, py - 23.5)
      }

      const inside = mouse !== null && mouse >= LEFT && mouse <= LEFT + w
      const aimed = inside ? end - SPAN * (1 - (mouse! - LEFT) / w) : 0
      const near = inside
        ? seen.reduce(
            (a, b) => (Math.abs(b[0] - aimed) < Math.abs(a[0] - aimed) ? b : a),
            seen[0]
          )
        : undefined
      const hit = near && Math.abs(near[0] - aimed) < 1500 && near[0] <= end
      hint.style.opacity = hit ? "1" : "0"
      if (!hit) return
      const at = x(near[0])
      pen.strokeStyle = css.getPropertyValue("--ring")
      pen.lineWidth = 1
      pen.beginPath()
      pen.moveTo(at, TOP)
      pen.lineTo(at, TOP + h)
      pen.stroke()
      SERIES.forEach((s, i) => {
        pen.fillStyle = css.getPropertyValue(s.color.slice(4, -1))
        pen.beginPath()
        pen.arc(at, y(near[s.at]), 4.5, 0, 7)
        pen.fill()
        values[i].textContent = `${mbps(near[s.at]).toFixed(1)} Mbps`
      })
      when.textContent = `${Math.max(0, Math.round((end - near[0]) / 1000))}s ago`
      hint.style.transform = `translate(${at + (at > width - 200 ? -hint.offsetWidth - 12 : 12)}px, ${TOP + 12}px)`
    }

    const size = new ResizeObserver(() => {
      ;[width, height] = [node.clientWidth, node.clientHeight]
      view.width = width * devicePixelRatio
      view.height = height * devicePixelRatio
    })
    const move = (e: PointerEvent) =>
      (mouse = e.clientX - node.getBoundingClientRect().left)
    const leave = () => (mouse = null)
    size.observe(node)
    node.addEventListener("pointermove", move)
    node.addEventListener("pointerleave", leave)
    frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
      size.disconnect()
      node.removeEventListener("pointermove", move)
      node.removeEventListener("pointerleave", leave)
    }
  }, [bare])

  return (
    <div
      ref={box}
      className={cn("relative h-60 w-full", className)}
      role="img"
      aria-label="Network speed, last two minutes"
    >
      <canvas ref={canvas} className="absolute inset-0 size-full" />
      <div
        ref={tip}
        className={cn(
          "pointer-events-none absolute top-0 left-0 grid w-44 gap-1.5 rounded-2xl bg-popover px-4 py-3 text-xs text-popover-foreground opacity-0 shadow-xl ring-1 ring-border transition-opacity"
        )}
      >
        <span data-when className="font-medium" />
        {SERIES.map((s) => (
          <span key={s.key} className="flex items-center gap-2">
            <Key color={s.color} />
            <span className="text-muted-foreground">{s.name}</span>
            <span data-value className="ml-auto font-medium tabular-nums" />
          </span>
        ))}
      </div>
    </div>
  )
}
