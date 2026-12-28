import { Art } from "@/components/art"
import { Link, useLocation } from "@tanstack/react-router"
import type { CSSProperties, ReactNode } from "react"
import { Key } from "@/components/charts"
import {
  ArrowLeftIcon,
  ArrowUpRightIcon,
  ChevronDownIcon,
  type Icon,
} from "@/components/icons"
import { Skeletal } from "@/components/skeletal"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { sectionOf } from "@/lib/nav"
import { cn } from "@/lib/utils"

export const surface =
  "flex min-w-0 flex-col overflow-hidden rounded-[1.75rem] border bg-card"

/** The room every page has around it. */
export const room = "mx-auto w-full max-w-[1520px] px-4 sm:px-10"

/** A page with its name, the way back, and the way to its neighbours. */
export function Page({
  title,
  back,
  actions,
  children,
}: {
  title: string
  /** Where it was opened from, when that isn't the page of its section. */
  back?: { to: string; label: string }
  actions?: ReactNode
  children: ReactNode
}) {
  const path = useLocation({ select: (l) => l.pathname })
  const section = sectionOf(path)
  const from = back ?? (section && path !== section.to ? section : undefined)
  const beside = !back && from ? section!.pages : []
  const heading = "font-display text-4xl font-semibold sm:text-5xl"
  return (
    <div className={cn(room, "grid grid-cols-[minmax(0,1fr)] gap-5 pt-4")}>
      <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-4 pb-2">
        <div className="flex min-w-0 items-center gap-4">
          {from && (
            <Button
              variant="secondary"
              size="icon"
              aria-label={`Back to ${from.label}`}
              title={from.label}
              nativeButton={false}
              render={<Link to={from.to} />}
            >
              <ArrowLeftIcon />
            </Button>
          )}
          {beside.length ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <button
                    type="button"
                    className="group flex min-w-0 items-center gap-2.5 rounded-2xl text-left outline-none focus-visible:underline"
                  />
                }
              >
                <h1
                  className={cn(heading, "truncate pb-1 tracking-tight")}
                  data-known
                >
                  {title}
                </h1>
                <ChevronDownIcon className="size-6 shrink-0 text-muted-foreground transition-transform duration-300 ease-fluid group-aria-expanded:rotate-180" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-56">
                {beside.map(({ to, label, icon: Icon }) => (
                  <DropdownMenuItem
                    key={to}
                    className={cn(to === path && "bg-lime-soft text-lime-text")}
                    render={<Link to={to} />}
                  >
                    <Icon className="opacity-70" />
                    {label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <h1
              className={cn(heading, "truncate pb-1 tracking-tight")}
              data-known
            >
              {title}
            </h1>
          )}
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        )}
      </div>
      {children}
    </div>
  )
}

export function Panel({
  title,
  detail,
  actions,
  footer,
  flush,
  className,
  children,
}: {
  title?: ReactNode
  detail?: ReactNode
  actions?: ReactNode
  footer?: ReactNode
  flush?: boolean
  className?: string
  children?: ReactNode
}) {
  return (
    <section className={cn(surface, className)}>
      {title && (
        <div className="flex min-h-18 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-6 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <h2 className="font-display text-xl font-semibold tracking-tight">
              {title}
            </h2>
            {detail && (
              <span className="text-[13px] text-muted-foreground tabular-nums">
                {detail}
              </span>
            )}
          </div>
          {actions && (
            <div className="flex flex-wrap items-center gap-2">{actions}</div>
          )}
        </div>
      )}
      {children && (
        <div
          className={cn(
            "min-w-0 flex-1",
            !flush && "p-6",
            !flush && title && "pt-1"
          )}
        >
          {children}
        </div>
      )}
      {footer && (
        <div className="flex flex-wrap items-center justify-end gap-2 px-6 pt-2 pb-6">
          {footer}
        </div>
      )}
    </section>
  )
}

/** An icon in a circle. Lit when what it stands for is on. */
export function Round({
  icon: Icon,
  on,
  className,
}: {
  icon: Icon
  on?: boolean
  className?: string
}) {
  return (
    <span
      className={cn(
        "grid size-11 shrink-0 place-items-center rounded-full bg-foreground/[0.07] transition-colors duration-500",
        on && "bg-lime text-lime-foreground",
        className
      )}
    >
      <Icon className="size-5" />
    </span>
  )
}

/** Says that there is more inside. */
export function Enter({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-10 shrink-0 place-items-center rounded-full bg-foreground/[0.07] transition-[background-color,color] duration-300 group-hover/tile:bg-lime group-hover/tile:text-lime-foreground",
        className
      )}
    >
      <ArrowUpRightIcon className="size-4 transition-transform duration-500 ease-fluid group-hover/tile:rotate-45" />
    </span>
  )
}

/** What matters about a page, and the way into it. */
export function Tile({
  to,
  title,
  value,
  detail,
  art,
  className,
  children,
}: {
  to: string
  title: string
  value?: ReactNode
  detail?: ReactNode
  /** A picture behind it, on the right. */
  art?: ReactNode
  className?: string
  children?: ReactNode
}) {
  return (
    <Link
      to={to}
      className={cn(
        surface,
        "group/tile relative min-h-56 transition-[border-color,background-color] duration-300 outline-none hover:border-foreground/20 focus-visible:border-ring",
        className
      )}
    >
      {art}
      <div className="relative flex items-start justify-between gap-4 p-6">
        <div className="grid min-w-0 grid-cols-1 gap-1">
          <h2 className="text-sm text-muted-foreground" data-known>
            {title}
          </h2>
          {value !== undefined && (
            <span className="truncate font-display text-4xl leading-11 font-semibold tracking-tight">
              {value}
            </span>
          )}
          {detail !== undefined && (
            <span className="h-5 truncate text-[13px] text-muted-foreground tabular-nums">
              {detail}
            </span>
          )}
        </div>
        <Enter />
      </div>
      {children && (
        <div className="relative mt-auto min-w-0 px-6 pb-6">{children}</div>
      )}
    </Link>
  )
}

/** A smaller way into a page, with one line about it. */
export function Door({
  to,
  icon,
  title,
  detail,
  on,
}: {
  to: string
  icon: Icon
  title: string
  detail?: ReactNode
  on?: boolean
}) {
  return (
    <Link
      to={to}
      className="group/tile flex min-h-20 min-w-0 items-center gap-4 rounded-[1.75rem] border bg-card px-5 transition-colors duration-300 outline-none hover:border-foreground/20 focus-visible:border-ring"
    >
      <Round icon={icon} on={on} />
      <span className="grid min-w-0 flex-1 grid-cols-1">
        <span className="truncate text-sm font-medium" data-known>
          {title}
        </span>
        {detail !== undefined && (
          <span className="h-5 truncate text-[13px] text-muted-foreground tabular-nums">
            {detail}
          </span>
        )}
      </span>
      <ArrowUpRightIcon
        aria-hidden
        className="size-4 shrink-0 text-muted-foreground transition-[transform,color] duration-500 ease-fluid group-hover/tile:rotate-45 group-hover/tile:text-foreground"
      />
    </Link>
  )
}

/** One of a list. With `onOpen`, the rest about it is one click away. */
export function Item({
  lead,
  title,
  text,
  onOpen,
  children,
}: {
  lead?: ReactNode
  title: ReactNode
  text?: ReactNode
  onOpen?: () => void
  /** What stays clickable by itself, at the end. */
  children?: ReactNode
}) {
  return (
    <li className="group/item relative flex min-h-17 items-center gap-4 px-6 py-2.5 text-sm transition-colors has-[>button:hover]:bg-foreground/[0.03]">
      {lead}
      <span className="grid min-w-0 flex-1 grid-cols-1 gap-0.5">
        <span className="flex min-w-0 items-center gap-2 font-medium">
          {typeof title === "string" ? (
            <span className="truncate">{title}</span>
          ) : (
            title
          )}
        </span>
        {text !== undefined && (
          <span className="truncate text-[13px] text-muted-foreground tabular-nums">
            {text}
          </span>
        )}
      </span>
      {onOpen && (
        <button
          type="button"
          aria-label={typeof title === "string" ? `Open ${title}` : "Open"}
          onClick={onOpen}
          className="absolute inset-0 outline-none focus-visible:bg-foreground/5"
        />
      )}
      {children && (
        <span className="relative flex shrink-0 items-center gap-2">
          {children}
        </span>
      )}
    </li>
  )
}

export function Dot({ ok, live }: { ok: boolean | null; live?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block size-2 shrink-0 rounded-full transition-colors duration-500",
        ok === null
          ? "bg-muted-foreground/50"
          : ok
            ? "bg-success"
            : "bg-destructive",
        live && "pulse-dot"
      )}
    />
  )
}

export function Blank({
  picture,
  children,
}: {
  picture?: boolean
  children: ReactNode
}) {
  return (
    <div className="grid justify-items-center px-6 pt-10 pb-14 text-center text-sm text-muted-foreground">
      {picture && (
        <Art
          name="empty"
          width={260}
          className="float mb-6 aspect-square w-64 object-contain"
        />
      )}
      {children}
    </div>
  )
}

export function Load<T>({
  query,
  children,
}: {
  query: { data: T | undefined; error: Error | null; sample?: unknown }
  children: (data: T) => ReactNode
}) {
  if (query.data !== undefined) return children(query.data)
  if (query.error) return <Blank>{query.error.message}</Blank>
  if (query.sample === undefined) return null
  return <Skeletal>{children(query.sample as T)}</Skeletal>
}

export type Figure = {
  label: string
  value: ReactNode
  detail?: ReactNode
  color?: string
}

/** A chart with its totals on top. With `onPick`, a total chooses what the chart shows. */
export function ChartPanel({
  figures,
  picked,
  onPick,
  actions,
  children,
}: {
  figures: Figure[]
  picked?: number
  onPick?: (i: number) => void
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <section className={surface}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 p-4">
        <div
          className="grid min-w-0 grow basis-[min(100%,calc(var(--figures)*9rem))] grid-cols-2 gap-1 sm:grid-cols-[repeat(var(--figures),minmax(0,11rem))]"
          style={{ "--figures": figures.length } as CSSProperties}
        >
          {figures.map((f, i) => {
            const content = (
              <>
                <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
                  {f.color && <Key color={f.color} />}
                  {f.label}
                </span>
                <span className="truncate font-display text-3xl font-semibold tracking-tight">
                  {f.value}
                </span>
                {f.detail !== undefined && (
                  <span className="h-5 truncate text-[13px] text-muted-foreground tabular-nums">
                    {f.detail}
                  </span>
                )}
              </>
            )
            const cell =
              "grid min-w-0 grid-cols-1 content-start gap-1 rounded-3xl px-4 py-3 text-left"
            return onPick ? (
              <button
                key={f.label}
                type="button"
                aria-pressed={i === picked}
                onClick={() => onPick(i)}
                className={cn(
                  cell,
                  "transition-colors duration-300 outline-none hover:bg-foreground/5 focus-visible:bg-foreground/5 aria-pressed:bg-foreground/[0.08]"
                )}
              >
                {content}
              </button>
            ) : (
              <div key={f.label} className={cell}>
                {content}
              </div>
            )
          })}
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2 p-2">{actions}</div>
        )}
      </div>
      <div className="px-5 pb-5">{children}</div>
    </section>
  )
}
