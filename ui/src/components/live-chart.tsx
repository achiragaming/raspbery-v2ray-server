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
const LEFT = 44
const RIGHT = 12
const TOP = 8
const BOTTOM = 28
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

export function LiveChart({ data }: { data: Sample[] }) {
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
      for (let i = 0; i <= 4; i++) {
        const level = Math.round(TOP + h * (1 - i / 4)) + 0.5
        pen.beginPath()
        pen.moveTo(LEFT, level)
        pen.lineTo(LEFT + w, level)
        pen.stroke()
        pen.fillText(String(+((top * i) / 4).toFixed(2)), LEFT - 10, level)
      }
      TICKS.forEach((s) => {
        pen.textAlign = s ? "center" : "right"
        pen.fillText(
          s ? `${s}s ago` : "Now",
          s ? x(end - s * 1000) : LEFT + w,
          height - 8
        )
      })

      pen.save()
      pen.beginPath()
      pen.rect(LEFT, 0, w, TOP + h + 1)
      pen.clip()
      for (const s of SERIES) {
        const color = css.getPropertyValue(s.color.slice(4, -1))
        const fill = pen.createLinearGradient(0, TOP, 0, TOP + h)
        fill.addColorStop(0, color)
        fill.addColorStop(1, "transparent")
        for (const run of runs(seen)) {
          const xs = run.map((p) => x(p[0]))
          const ys = run.map((p) => y(p[s.at]))
          const line = new Path2D()
          line.moveTo(xs[0], ys[0])
          curve(line, xs, ys)
          const area = new Path2D(line)
          area.lineTo(xs.at(-1)!, TOP + h)
          area.lineTo(xs[0], TOP + h)
          pen.globalAlpha = 0.3
          pen.fillStyle = fill
          pen.fill(area)
          pen.globalAlpha = 1
          pen.strokeStyle = color
          pen.lineWidth = 1.75
          pen.stroke(line)
        }
      }
      pen.restore()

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
        pen.arc(at, y(near[s.at]), 3.5, 0, 7)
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
  }, [])

  return (
    <div
      ref={box}
      className="relative h-60 w-full"
      role="img"
      aria-label="Network speed, last two minutes"
    >
      <canvas ref={canvas} className="absolute inset-0 size-full" />
      <div
        ref={tip}
        className={cn(
          "pointer-events-none absolute top-0 left-0 grid w-44 gap-1.5 rounded-xl border bg-popover px-3 py-2 text-xs opacity-0 shadow-xl transition-opacity"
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
