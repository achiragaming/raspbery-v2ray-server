import { cn } from "@/lib/utils"

/** Drawn for this dashboard, from the prompts in `art/prompts.md`. */
const files = import.meta.glob<string>("@/art/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
})
const sizes = new Map<string, [url: string, width: number][]>()
for (const [path, url] of Object.entries(files)) {
  const [, name, width] = /([a-z-]+)-(\d+)\.webp$/.exec(path) ?? []
  if (name) sizes.set(name, [...(sizes.get(name) ?? []), [url, Number(width)]])
}
sizes.forEach((all) => all.sort((a, b) => a[1] - b[1]))

/** The smallest file that is still wide enough. */
export const artOf = (name: string, width = Infinity) => {
  const all = sizes.get(name)
  return (all?.find(([, w]) => w >= width) ?? all?.at(-1))?.[0]
}

/** A picture in the corner of a tile. On a phone it makes room for the words. */
export function CornerArt({
  name,
  className,
}: {
  name: string
  className?: string
}) {
  return (
    <Art
      name={name}
      width={280}
      className={cn(
        "absolute right-18 bottom-3 size-50 object-contain transition-transform duration-1000 ease-fluid group-hover/tile:-translate-y-2 max-sm:right-3 max-sm:bottom-2 max-sm:size-30",
        className
      )}
    />
  )
}

/** A picture in the size the screen needs. It has its place before it is there. */
export function Art({
  name,
  width,
  className,
  eager,
}: {
  name: string
  /** How wide it is shown, in CSS pixels. */
  width: number
  className?: string
  eager?: boolean
}) {
  const all = sizes.get(name)
  if (!all) return <span aria-hidden className={className} />
  return (
    <img
      src={all[0][0]}
      srcSet={all.map(([url, w]) => `${url} ${w}w`).join(", ")}
      sizes={`${width}px`}
      alt=""
      draggable={false}
      decoding="async"
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : undefined}
      className={cn("pointer-events-none select-none", className)}
    />
  )
}
