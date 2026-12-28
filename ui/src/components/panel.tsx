import type { UseQueryResult } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { Key } from "@/components/charts"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

export const surface =
  "flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-card"

export function Page({
  title,
  actions,
  children,
}: {
  title: string
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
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
        <div className="flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-6 py-4">
          <div className="flex min-w-0 items-baseline gap-2">
            <h2 className="font-medium">{title}</h2>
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
        <div className="flex min-h-14 flex-wrap items-center justify-end gap-2 border-t bg-muted/30 px-6 py-3">
          {footer}
        </div>
      )}
    </section>
  )
}

export function Dot({ ok }: { ok: boolean | null }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block size-2 shrink-0 rounded-full",
        ok === null
          ? "bg-muted-foreground/50"
          : ok
            ? "bg-success"
            : "bg-destructive"
      )}
    />
  )
}

export function Blank({ children }: { children: ReactNode }) {
  return (
    <div className="px-6 pt-8 pb-12 text-center text-sm text-muted-foreground">
      {children}
    </div>
  )
}

export function Load<T>({
  query,
  children,
}: {
  query: UseQueryResult<T>
  children: (data: T) => ReactNode
}) {
  if (query.data !== undefined) return children(query.data)
  if (query.error) return <Blank>{query.error.message}</Blank>
  return (
    <div className="grid gap-3 p-6">
      <Skeleton className="h-4 w-2/5" />
      <Skeleton className="h-4 w-3/5" />
      <Skeleton className="h-4 w-1/2" />
    </div>
  )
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
  children,
}: {
  figures: Figure[]
  picked?: number
  onPick?: (i: number) => void
  children: ReactNode
}) {
  return (
    <section className={surface}>
      <div
        className={cn(
          "grid grid-cols-2 border-b",
          figures.length === 3 && "sm:grid-cols-3",
          figures.length === 4 && "lg:grid-cols-4"
        )}
      >
        {figures.map((f, i) => {
          const cell = cn(
            "grid content-start gap-1.5 px-6 py-5 text-left",
            i % 2 === 1 && "border-l",
            i >= 2 &&
              (figures.length === 3
                ? "max-sm:border-t sm:border-l"
                : "max-lg:border-t lg:border-l"),
            figures.length === 3 && i === 2 && "max-sm:col-span-2"
          )
          const content = (
            <>
              <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
                {f.color && <Key color={f.color} />}
                {f.label}
              </span>
              <span className="truncate text-2xl font-semibold tracking-tight tabular-nums lg:text-[28px] lg:leading-9">
                {f.value}
              </span>
              {f.detail !== undefined && (
                <span className="h-5 truncate text-[13px] text-muted-foreground tabular-nums">
                  {f.detail}
                </span>
              )}
            </>
          )
          return onPick ? (
            <button
              key={f.label}
              type="button"
              aria-pressed={i === picked}
              onClick={() => onPick(i)}
              className={cn(
                cell,
                "transition-colors outline-none hover:bg-muted/40 focus-visible:bg-muted/40 aria-pressed:bg-muted/60"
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
      <div className="p-6 pl-4">{children}</div>
    </section>
  )
}
