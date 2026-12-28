import { Link } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { Art } from "@/components/art"
import {
  heldBy,
  isNew,
  isOnline,
  nameOf,
  pictureOf,
  statusOf,
} from "@/components/device-about"
import { Dot, Enter } from "@/components/panel"
import { Ring } from "@/components/shapes"
import { Badge } from "@/components/ui/badge"
import type { Device } from "@/lib/api"
import { cn } from "@/lib/utils"

/** A device as something to pick up. */
export function DeviceCard({
  device: d,
  share,
  doing,
  figure,
  children,
}: {
  device: Device
  /** Its part of all traffic. */
  share: number
  /** Such as "watching YouTube". */
  doing?: string
  figure: ReactNode
  children?: ReactNode
}) {
  const online = isOnline(d)
  const held = heldBy(d).length > 0
  return (
    <article className="group/tile relative flex h-88 min-w-0 flex-col rounded-[1.75rem] border bg-card p-5 transition-[border-color,transform] duration-500 ease-fluid focus-within:border-ring hover:border-foreground/20">
      <Link
        to="/common/devices/$ip"
        params={{ ip: d.ip }}
        aria-label={nameOf(d)}
        className="absolute inset-0 z-10 rounded-[inherit] outline-none"
      />
      <div className="flex items-start justify-between">
        <Ring
          part={share}
          color={held ? "var(--destructive)" : "var(--chart-1)"}
        >
          {share >= 0.995 ? "100" : Math.round(share * 100)}%
        </Ring>
        <Enter />
      </div>
      <Art
        name={pictureOf(d)}
        width={160}
        className={cn(
          "mx-auto -mt-6 size-36 object-contain transition-[transform,filter,opacity] duration-700 ease-fluid group-hover/tile:-translate-y-1.5 group-hover/tile:scale-105",
          !online && "opacity-55 grayscale-80"
        )}
      />
      <div className="mt-auto grid grid-cols-1 gap-0.5 pb-4">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="truncate font-display text-xl leading-7 font-semibold tracking-tight">
            {nameOf(d)}
          </h3>
          {isNew(d) && <Badge>New</Badge>}
        </div>
        <p className="flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground">
          <Dot
            ok={held ? false : online ? true : null}
            live={online && !held}
          />
          <span className="min-w-0 truncate">
            {held ? statusOf(d) : (doing ?? statusOf(d))}
          </span>
          <span className="ml-auto shrink-0 text-foreground tabular-nums">
            {figure}
          </span>
        </p>
      </div>
      <div className="relative z-20 flex items-center gap-2">{children}</div>
    </article>
  )
}
