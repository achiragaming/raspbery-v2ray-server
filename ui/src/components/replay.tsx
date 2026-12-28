import { Dialog } from "@base-ui/react/dialog"
import { useEffect, useRef, useState } from "react"
import { DOWN, Key, UP } from "@/components/charts"
import { PauseIcon, PlayIcon, XIcon } from "@/components/icons"
import { Rolling } from "@/components/rolling"
import { Button } from "@/components/ui/button"
import { DialogOverlay, DialogPortal } from "@/components/ui/dialog"
import type { Usage } from "@/lib/api"
import { bytes, isPast } from "@/lib/format"
import { isCalm } from "@/lib/motion"

type Points = Usage["points"]
const LONG = 12

const hour = (t: number) =>
  new Date(t * 1000).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  })

function Bars({ points, at }: { points: Points; at: number }) {
  const most = Math.max(1, ...points.map((p) => p.down + p.up))
  return (
    <div className="flex size-full items-end gap-1 sm:gap-2" aria-hidden>
      {points.map((p, i) => {
        const part = Math.min(1, Math.max(0, at - i))
        const all = p.down + p.up
        return (
          <span
            key={p.t}
            className="relative flex h-full min-w-0 flex-1 flex-col justify-end gap-0.5"
          >
            <span className="absolute inset-0 rounded-full bg-foreground/[0.05]" />
            <span
              className="relative rounded-full bg-foreground"
              style={{ height: `${(p.up / most) * part * 100}%` }}
            />
            <span
              className="relative rounded-full bg-lime"
              style={{
                height: `${Math.max(part ? 1.5 : 0, ((all - p.up) / most) * part * 100)}%`,
              }}
            />
          </span>
        )
      })}
    </div>
  )
}

function Player({ points }: { points: Points }) {
  const [at, setAt] = useState(0)
  const [playing, setPlaying] = useState(true)
  const end = points.length
  useEffect(() => {
    if (!playing) return
    let frame = 0
    let before = performance.now()
    const step = (clock: number) => {
      const by = ((clock - before) / 1000 / LONG) * end
      before = clock
      setAt((n) => {
        if (n + by >= end) setPlaying(false)
        return Math.min(end, n + by)
      })
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [playing, end])
  const sum = (key: "down" | "up") =>
    points.reduce((n, p, i) => n + p[key] * Math.min(1, Math.max(0, at - i)), 0)
  const first = points[0]?.t ?? 0
  const play = () => {
    if (at >= end) setAt(0)
    setPlaying(!playing)
  }
  return (
    <div className="flex h-full flex-col gap-6 p-6 sm:p-10">
      <div className="flex flex-wrap items-end gap-x-12 gap-y-3 pr-12">
        <Dialog.Title className="font-display text-7xl leading-none font-semibold tracking-[-0.04em] tabular-nums sm:text-9xl">
          {hour(first + Math.floor((at * 3600) / 600) * 600)}
        </Dialog.Title>
        <div className="flex gap-8 pb-2">
          {[
            { ...DOWN, value: sum("down") },
            { ...UP, value: sum("up") },
          ].map((s) => (
            <div key={s.key} className="grid">
              <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
                <Key color={s.color} />
                {s.name}
              </span>
              <span className="font-display text-3xl font-semibold tracking-tight">
                <Rolling value={s.value} format={bytes} />
              </span>
            </div>
          ))}
        </div>
      </div>
      <button
        type="button"
        aria-label={playing ? "Pause" : "Play"}
        onClick={play}
        className="min-h-0 flex-1 outline-none"
      >
        <Bars points={points} at={at} />
      </button>
      <div className="flex items-center gap-4">
        <Button
          variant="lime"
          size="icon-lg"
          aria-label={playing ? "Pause" : "Play"}
          onClick={play}
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </Button>
        <input
          type="range"
          className="range flex-1"
          aria-label="Time"
          aria-valuetext={hour(first + at * 3600)}
          min={0}
          max={end}
          step={0.01}
          value={at}
          style={{ "--part": `${(at / end) * 100}%` } as React.CSSProperties}
          onChange={(e) => {
            setPlaying(false)
            setAt(Number(e.target.value))
          }}
        />
      </div>
    </div>
  )
}

/** The day as a film. A small play button follows the pointer, the film opens out of its poster. After the video player of Skiper UI (skiper67) by @gurvinder-singh02, gxuri.me. */
export function Replay({ points: all }: { points: Points }) {
  const points = all.filter((p) => isPast(p.t))
  const poster = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const follow = (e: React.PointerEvent) => {
    const box = poster.current!.getBoundingClientRect()
    poster.current!.style.setProperty("--x", `${e.clientX - box.left}px`)
    poster.current!.style.setProperty("--y", `${e.clientY - box.top}px`)
  }
  if (points.length < 2) return null
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(on) => {
        const box = poster.current!.getBoundingClientRect()
        const edge = [
          box.top,
          innerWidth - box.right,
          innerHeight - box.bottom,
          box.left,
        ].map((n) => `${Math.max(0, n)}px`)
        document.documentElement.style.setProperty(
          "--poster",
          isCalm() ? "inset(0)" : `inset(${edge.join(" ")} round 2rem)`
        )
        setOpen(on)
      }}
    >
      <Dialog.Trigger
        ref={poster}
        onPointerMove={follow}
        className="group/poster relative flex h-44 items-start overflow-hidden rounded-[2rem] border bg-card p-6 text-left outline-none focus-visible:border-ring"
      >
        <div className="absolute inset-x-6 bottom-0 h-28 mask-t-from-20% opacity-45 transition-[opacity,scale] duration-700 ease-fluid group-hover/poster:opacity-90">
          <Bars points={points} at={points.length} />
        </div>
        <span className="relative font-display text-2xl font-semibold tracking-tight">
          Replay today
        </span>
        <span
          aria-hidden
          className="absolute top-0 left-0 flex h-11 translate-x-[calc(var(--x,50%)-50%)] translate-y-[calc(var(--y,50%)-50%)] items-center gap-2 rounded-full bg-lime px-5 text-sm font-medium text-lime-foreground opacity-0 transition-[opacity,translate] duration-300 ease-out group-hover/poster:opacity-100 group-focus-visible/poster:opacity-100"
        >
          <PlayIcon className="size-4" />
          Play
        </span>
      </Dialog.Trigger>
      <DialogPortal>
        <DialogOverlay className="bg-background/60 backdrop-blur-xl" />
        <Dialog.Popup className="film fixed inset-0 z-50 outline-none">
          <div className="absolute inset-3 overflow-hidden rounded-[2rem] border bg-popover sm:inset-10">
            <Player points={points} />
            <Dialog.Close
              render={
                <Button
                  variant="secondary"
                  size="icon"
                  aria-label="Close"
                  className="absolute top-6 right-6"
                />
              }
            >
              <XIcon />
            </Dialog.Close>
          </div>
        </Dialog.Popup>
      </DialogPortal>
    </Dialog.Root>
  )
}
