import { useEffect, useRef } from "react"
import { Art, artOf } from "@/components/art"
import type { Mood } from "@/components/internet-status"
import { cn } from "@/lib/utils"

const VERTEX = `
attribute vec2 at;
varying vec2 uv;
void main() {
  uv = vec2(at.x + 1.0, 1.0 - at.y) / 2.0;
  gl_Position = vec4(at, 0.0, 1.0);
}`

/** Moves every point by how near it is, and lets light run along the cables. */
const FRAGMENT = `
precision highp float;
varying vec2 uv;
uniform sampler2D picture, depth;
uniform vec2 view;
uniform float run, power, alarm;
void main() {
  vec2 at = uv;
  for (int i = 0; i < 6; i++)
    at = uv + view * (texture2D(depth, at).r - 0.45);
  vec4 c = texture2D(picture, at);
  vec3 plain = c.a > 0.0 ? c.rgb / c.a : vec3(0.0);
  float lime = smoothstep(0.16, 0.42, min(plain.g, plain.r * 1.25) - plain.b)
    * smoothstep(0.45, 0.75, plain.g);
  float wave = pow(0.5 + 0.5 * sin(at.y * 26.0 + at.x * 5.0 + run), 5.0);
  vec3 lit = plain + lime * vec3(0.75, 1.0, 0.25) * wave * 0.75;
  float grey = dot(plain, vec3(0.3, 0.59, 0.11));
  vec3 dark = mix(vec3(grey), plain, 0.18) * 0.62 * (1.0 - lime * 0.6);
  vec3 warm = mix(lit, lit * vec3(1.25, 0.72, 0.45), lime * alarm);
  gl_FragColor = vec4(mix(dark, warm, power), 1.0) * c.a;
}`

function picture(url: string) {
  const image = new Image()
  image.decoding = "async"
  image.src = url
  return image.decode().then(() => image)
}

function start(pen: WebGLRenderingContext) {
  const program = pen.createProgram()
  for (const [kind, text] of [
    [pen.VERTEX_SHADER, VERTEX],
    [pen.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = pen.createShader(kind)!
    pen.shaderSource(shader, text)
    pen.compileShader(shader)
    pen.attachShader(program, shader)
  }
  pen.linkProgram(program)
  if (!pen.getProgramParameter(program, pen.LINK_STATUS)) return null
  pen.useProgram(program)
  pen.bindBuffer(pen.ARRAY_BUFFER, pen.createBuffer())
  pen.bufferData(
    pen.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    pen.STATIC_DRAW
  )
  const at = pen.getAttribLocation(program, "at")
  pen.enableVertexAttribArray(at)
  pen.vertexAttribPointer(at, 2, pen.FLOAT, false, 0, 0)
  return program
}

/** The home, hanging in the air. It turns with the pointer, its cables carry the traffic, and without internet its lights go out. */
export function Island({
  mood,
  mbps,
  className,
}: {
  mood: Mood
  mbps: number
  className?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const now = useRef({ mood, mbps })
  useEffect(() => {
    now.current = { mood, mbps }
  }, [mood, mbps])

  useEffect(() => {
    const [home, depth] = [artOf("home"), artOf("home-depth")]
    const [node, view] = [box.current!, canvas.current!]
    if (
      !home ||
      !depth ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return
    let [frame, before, run, power, alarm] = [0, 0, 0, 1, 0]
    let [seen, stopped] = [true, false]
    let draw: ((clock: number) => void) | null = null
    const pointer = { x: 0, y: 0 }
    const turn = { x: 0, y: 0 }

    const wake = () => {
      cancelAnimationFrame(frame)
      if (draw && seen && !stopped) frame = requestAnimationFrame(draw)
    }
    void Promise.all([picture(home), picture(depth)])
      .then((images) => {
        const pen = view.getContext("webgl", { premultipliedAlpha: true })
        const program = !stopped && pen && start(pen)
        if (!program) return
        pen.pixelStorei(pen.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
        images.forEach((image, i) => {
          pen.activeTexture(pen.TEXTURE0 + i)
          pen.bindTexture(pen.TEXTURE_2D, pen.createTexture())
          pen.texImage2D(
            pen.TEXTURE_2D,
            0,
            pen.RGBA,
            pen.RGBA,
            pen.UNSIGNED_BYTE,
            image
          )
          for (const wrap of [pen.TEXTURE_WRAP_S, pen.TEXTURE_WRAP_T])
            pen.texParameteri(pen.TEXTURE_2D, wrap, pen.CLAMP_TO_EDGE)
          pen.texParameteri(pen.TEXTURE_2D, pen.TEXTURE_MIN_FILTER, pen.LINEAR)
        })
        const spot = (name: string) => pen.getUniformLocation(program, name)
        pen.uniform1i(spot("picture"), 0)
        pen.uniform1i(spot("depth"), 1)
        const [uView, uRun, uPower, uAlarm] = [
          "view",
          "run",
          "power",
          "alarm",
        ].map(spot)
        draw = (clock) => {
          frame = requestAnimationFrame(draw!)
          const t = Math.min(0.1, (clock - before) / 1000)
          before = clock
          const size = Math.round(
            node.clientWidth * Math.min(2, devicePixelRatio)
          )
          if (view.width !== size) {
            view.width = view.height = size
            pen.viewport(0, 0, size, size)
          }
          const { mood, mbps } = now.current
          const ease = 1 - Math.exp(-4 * t)
          power += ((mood === "down" ? 0 : 1) - power) * ease
          alarm += ((mood === "slow" ? 1 : 0) - alarm) * ease
          run -= t * (1.2 + 5 * Math.min(1, Math.log10(1 + mbps) / 2.2))
          // A little life of its own, for phones and pointers that rest.
          const x = pointer.x + Math.sin(clock / 3400) * 0.22
          const y = pointer.y + Math.cos(clock / 4300) * 0.16
          turn.x += (x - turn.x) * ease * 0.7
          turn.y += (y - turn.y) * ease * 0.7
          pen.uniform2f(uView, turn.x * -0.05, turn.y * -0.035)
          pen.uniform1f(uRun, run)
          pen.uniform1f(uPower, power)
          pen.uniform1f(uAlarm, alarm)
          pen.drawArrays(pen.TRIANGLES, 0, 3)
          if (!node.dataset.alive) node.dataset.alive = ""
        }
        wake()
      })
      .catch(() => {
        // The plain picture stays.
      })

    const move = (e: PointerEvent) => {
      pointer.x = (e.clientX / innerWidth) * 2 - 1
      pointer.y = (e.clientY / innerHeight) * 2 - 1
    }
    const sight = new IntersectionObserver(([entry]) => {
      seen = entry.isIntersecting
      wake()
    })
    sight.observe(node)
    addEventListener("pointermove", move, { passive: true })
    return () => {
      stopped = true
      cancelAnimationFrame(frame)
      sight.disconnect()
      removeEventListener("pointermove", move)
      // React may start this again on the same canvas, so only the picture comes back.
      delete node.dataset.alive
    }
  }, [])

  return (
    <div
      ref={box}
      className={cn("group/island relative aspect-square", className)}
    >
      <Art
        name="home"
        width={640}
        eager
        className={cn(
          "absolute inset-0 size-full object-contain transition-[filter] duration-1000 group-data-alive/island:invisible",
          mood === "down" && "brightness-65 grayscale-80"
        )}
      />
      <canvas ref={canvas} className="absolute inset-0 size-full" />
    </div>
  )
}
