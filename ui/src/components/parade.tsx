import { useEffect, useRef } from "react"
import { artOf } from "@/components/art"
import { isOnline, nameOf, pictureOf } from "@/components/device-about"
import type { Device } from "@/lib/api"
import { isCalm, whileSeen } from "@/lib/motion"

type Walker = {
  picture: HTMLImageElement
  name: string
  /** 0 is far away, 1 is right in front. */
  depth: number
  x: number
  pace: number
  phase: number
}

/** Everything that is online at home, walking by. */
export function Parade({
  devices,
  className,
}: {
  devices: Device[]
  className?: string
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const online = devices.filter(isOnline).slice(0, 14)
  const who = online.map((d) => `${pictureOf(d)}|${nameOf(d)}`).join("\n")
  useEffect(() => {
    const view = canvas.current!
    const pen = view.getContext("2d")!
    const names = who.split("\n").filter(Boolean)
    const crowd = names.map((entry, i): Walker => {
      const [art, name] = entry.split("|")
      const picture = new Image()
      picture.src = artOf(art, 320) ?? ""
      const depth = names.length > 1 ? ((i * 0.618) % 1) * 0.9 + 0.1 : 0.8
      return {
        picture,
        name,
        depth,
        x: ((i + 0.5) / names.length) * 1.2 - 0.1,
        pace: (0.012 + depth * 0.018) * (i % 2 ? 1 : -1),
        phase: i * 1.9,
      }
    })
    crowd.sort((a, b) => a.depth - b.depth)
    const calm = isCalm()
    let before = 0
    return whileSeen(view, (clock) => {
      const step = Math.min(0.1, (clock - before) / 1000)
      before = clock
      const zoom = Math.min(2, devicePixelRatio)
      const [w, h] = [view.clientWidth, view.clientHeight]
      if (view.width !== Math.round(w * zoom)) {
        view.width = Math.round(w * zoom)
        view.height = Math.round(h * zoom)
      }
      pen.setTransform(zoom, 0, 0, zoom, 0, 0)
      pen.clearRect(0, 0, w, h)
      const ink = getComputedStyle(view).color
      for (const c of crowd) {
        if (!calm) c.x += c.pace * step
        // Out on one side, in on the other.
        if (c.x > 1.15) c.x = -0.15
        if (c.x < -0.15) c.x = 1.15
        const size = Math.min(h * 0.62, 190) * (0.42 + c.depth * 0.58)
        const x = c.x * w
        const y =
          h * (0.42 + c.depth * 0.14) +
          (calm ? 0 : Math.sin(clock / 900 + c.phase) * 5 * c.depth)
        if (!c.picture.complete || !c.picture.naturalWidth) continue
        pen.globalAlpha = 0.3 + c.depth * 0.7
        pen.drawImage(c.picture, x - size / 2, y - size / 2, size, size)
        if (c.depth < 0.45) continue
        pen.fillStyle = ink
        pen.globalAlpha = c.depth * 0.75
        pen.textAlign = "center"
        pen.font = `500 ${11 + c.depth * 2}px "Geist Variable", sans-serif`
        pen.fillText(c.name, x, y + size / 2 + 16)
      }
      pen.globalAlpha = 1
    })
  }, [who])
  return <canvas ref={canvas} aria-hidden className={className} />
}
