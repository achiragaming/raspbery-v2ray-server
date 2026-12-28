import { Link } from "@tanstack/react-router"
import { useState, type ReactNode } from "react"
import { Art } from "@/components/art"
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpRightIcon,
} from "@/components/icons"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export type Story = {
  key: string
  art: string
  about: string
  figure: ReactNode
  text: ReactNode
  to: string
}

/** What was worth knowing today, one after the other. Pointing at it holds it. */
export function Stories({ stories }: { stories: Story[] }) {
  const [at, setAt] = useState(0)
  const [way, setWay] = useState(1)
  const all = stories.length
  const active = Math.min(at, all - 1)
  const story = stories[active]
  if (!story) return null
  const go = (by: number) => {
    setWay(by)
    setAt((active + by + all) % all)
  }
  const next = stories[(active + 1) % all]
  return (
    <section
      aria-label="Today"
      className="stories grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_minmax(0,0.6fr)]"
      style={{ "--way": way } as React.CSSProperties}
    >
      <div className="relative grid h-72 place-items-center overflow-hidden rounded-[2rem] border bg-card lg:h-96">
        <div className="absolute inset-0 bg-[radial-gradient(70%_70%_at_50%_60%,color-mix(in_srgb,var(--smoke-near)_55%,transparent),transparent)]" />
        <span className="absolute top-5 left-6 font-display text-lg text-muted-foreground tabular-nums">
          {active + 1}
          <span className="opacity-50"> / {all}</span>
        </span>
        <Art
          key={story.key}
          name={story.art}
          width={360}
          className="story-in relative size-60 object-contain lg:size-80"
        />
      </div>
      <div className="relative flex min-h-80 flex-col rounded-[2rem] border bg-card p-6 sm:p-8">
        <div key={story.key} className="story-in grid gap-3" aria-live="off">
          <span className="text-sm text-muted-foreground">{story.about}</span>
          <span className="line-clamp-2 font-display text-4xl leading-[1.08] font-semibold tracking-[-0.03em] sm:text-6xl">
            {story.figure}
          </span>
          <p className="line-clamp-3 max-w-md text-pretty text-muted-foreground">
            {story.text}
          </p>
        </div>
        <div className="mt-auto flex items-center gap-2 pt-6">
          <Button nativeButton={false} render={<Link to={story.to} />}>
            See more
          </Button>
          <Button
            variant="secondary"
            size="icon"
            aria-label="Previous"
            className="ml-auto"
            onClick={() => go(-1)}
          >
            <ArrowLeftIcon />
          </Button>
          <Button
            variant="secondary"
            size="icon"
            aria-label="Next"
            onClick={() => go(1)}
          >
            <ArrowRightIcon />
          </Button>
        </div>
        <span
          aria-hidden
          className="absolute inset-x-8 bottom-0 h-0.5 overflow-hidden rounded-full"
        >
          <span
            key={story.key}
            className="story-time block size-full bg-lime"
            onAnimationEnd={() => go(1)}
          />
        </span>
      </div>
      <button
        type="button"
        onClick={() => go(1)}
        className={cn(
          "group/tile relative flex flex-col overflow-hidden rounded-[2rem] border bg-card p-6 text-left outline-none focus-visible:border-ring max-lg:hidden",
          all < 2 && "invisible"
        )}
      >
        <span className="flex items-start justify-between text-sm text-muted-foreground">
          Next
          <ArrowUpRightIcon className="size-4 rotate-45" />
        </span>
        <Art
          name={next.art}
          width={200}
          className="absolute top-1/2 left-1/2 size-44 -translate-x-1/2 -translate-y-1/2 object-contain opacity-70 transition-[scale,opacity] duration-700 ease-fluid group-hover/tile:scale-108 group-hover/tile:opacity-100"
        />
        <span className="absolute inset-x-6 bottom-5 truncate font-medium">
          {next.about}
        </span>
      </button>
    </section>
  )
}
