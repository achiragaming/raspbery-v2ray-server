import { useEffect, useRef } from "react"
import { isCalm, whileSeen } from "@/lib/motion"
import { cn } from "@/lib/utils"

const VERTEX = `
attribute vec2 at;
void main() { gl_Position = vec4(at, 0.0, 1.0); }`

const FRAGMENT = `
precision highp float;
uniform vec2 size;
uniform float t;
uniform vec3 near, far, light;
// Only whole numbers, so that nothing is rounded differently on two sides of an edge.
float wrap(float n) { return n - floor((n + 0.5) / 289.0) * 289.0; }
float mix289(float n) { return wrap((34.0 * n + 1.0) * n); }
float hash(vec2 p) {
  return mix289(mix289(wrap(p.x)) + wrap(p.y)) / 288.0;
}
float grain(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float cloud(vec2 p) {
  float sum = 0.0, part = 0.55;
  mat2 spin = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    sum += noise(p) * part;
    p = spin * p * 2.07 + vec2(7.3, 3.9);
    part *= 0.5;
  }
  return sum;
}
void main() {
  vec2 p = (gl_FragCoord.xy - size * 0.5) / size.y;
  vec2 drift = vec2(
    cloud(p * 1.15 + vec2(-t * 0.16, t * 0.10)),
    cloud(p * 1.05 + vec2(4.2 + t * 0.12, 7.1 - t * 0.14))) - 0.5;
  vec2 flow = p + drift * 0.88;
  flow.y += sin(p.x * 1.65 - t * 1.15) * 0.13;
  float broad = cloud(flow * 1.22 + vec2(t * 0.12, -t * 0.08));
  float veil = cloud(flow * 1.48 + vec2(8.5 - t * 0.13, 2.8 + t * 0.09));
  float ribbon = 0.5 + 0.5 * sin(flow.y * 6.2 + flow.x * 1.45 + drift.x * 4.8 - t * 1.85);
  float other = 0.5 + 0.5 * sin(flow.y * 5.0 - flow.x * 2.15 + drift.y * 4.2 + t * 1.55 + 2.4);
  vec3 c = mix(far, near, smoothstep(0.26, 0.82, broad + ribbon * 0.20));
  c = mix(c, light, smoothstep(0.42, 0.9, veil + other * 0.2) * (0.04 + other * 0.22));
  c = mix(c, far, smoothstep(0.5, 1.0, length(p * vec2(0.62, 1.0))) * 0.55);
  c += (grain(gl_FragCoord.xy) - 0.5) / 160.0;
  gl_FragColor = vec4(c, 1.0);
}`

function paint(pen: WebGLRenderingContext) {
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

const rgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.trim().slice(i, i + 2), 16) / 255)

/** Smoke behind something. The more goes on, the faster it moves. */
export function Smoke({
  speed = 0,
  className,
}: {
  /** From 0, calm, to 1. */
  speed?: number
  className?: string
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const now = useRef(speed)
  useEffect(() => {
    now.current = speed
  }, [speed])
  useEffect(() => {
    const view = canvas.current!
    const pen = view.getContext("webgl", { antialias: false })
    const program = pen && paint(pen)
    if (!program) return
    const [size, time, ...colors] = ["size", "t", "near", "far", "light"].map(
      (name) => pen.getUniformLocation(program, name)
    )
    const calm = isCalm()
    let [t, before, pace, looked] = [20, 0, 0.1, 0]
    return whileSeen(view, (clock) => {
      // Smoke has no edges, so half the pixels and half the frames look the same.
      if (clock - before < 30) return
      const step = Math.min(0.1, (clock - before) / 1000)
      before = clock
      const [w, h] = [view.clientWidth, view.clientHeight].map((n) =>
        Math.max(1, Math.round(n / 2.5))
      )
      const resized = view.width !== w || view.height !== h
      if (resized) {
        view.width = w
        view.height = h
        pen.viewport(0, 0, w, h)
        pen.uniform2f(size, w, h)
      }
      const due = !looked || clock - looked > 400
      if (due) {
        looked = clock
        const style = getComputedStyle(view)
        ;["--smoke-near", "--smoke-far", "--smoke-light"].forEach((name, i) =>
          pen.uniform3fv(colors[i], rgb(style.getPropertyValue(name)))
        )
      }
      if (calm && !due && !resized) return
      pace += (0.1 + 0.55 * now.current - pace) * step
      if (!calm) t += step * pace
      pen.uniform1f(time, t)
      pen.drawArrays(pen.TRIANGLES, 0, 3)
      view.dataset.on = ""
    })
  }, [])
  return (
    <canvas
      ref={canvas}
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-0 size-full opacity-0 transition-opacity duration-1000 data-on:opacity-100",
        className
      )}
    />
  )
}
