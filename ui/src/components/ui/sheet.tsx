import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { useState, type ReactNode } from "react"
import { XIcon } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { DialogOverlay, DialogPortal } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"

/** Everything about one thing, beside the list it is in. On phones it comes from below. */
export function Sheet<T>({
  item,
  onClose,
  title,
  detail,
  icon,
  footer,
  wide,
  children,
}: {
  /** What it is about. Null closes it. */
  item: T | null | undefined
  onClose: () => void
  title: (item: T) => ReactNode
  detail?: (item: T) => ReactNode
  icon?: (item: T) => ReactNode
  footer?: (item: T) => ReactNode
  wide?: boolean
  children: (item: T) => ReactNode
}) {
  // While it closes, it still shows what it was about.
  const [last, setLast] = useState(item)
  if (item && item !== last) setLast(item)
  const shown = item ?? last
  return (
    <DialogPrimitive.Root
      open={!!item}
      onOpenChange={(open) => !open && onClose()}
    >
      <DialogPortal>
        <DialogOverlay className="bg-black/30 backdrop-blur-[3px]" />
        <DialogPrimitive.Popup
          data-slot="sheet"
          className={cn(
            "fixed z-50 flex flex-col overflow-hidden bg-popover text-sm text-popover-foreground shadow-2xl ring-1 ring-border transition-[transform,opacity] duration-500 ease-fluid outline-none data-ending-style:duration-250",
            "max-sm:inset-x-0 max-sm:bottom-0 max-sm:max-h-[88dvh] max-sm:rounded-t-[2rem] max-sm:data-ending-style:translate-y-full max-sm:data-starting-style:translate-y-full",
            "sm:inset-y-3 sm:right-3 sm:w-[calc(100%-1.5rem)] sm:rounded-[2rem] sm:data-ending-style:translate-x-[calc(100%+1rem)] sm:data-starting-style:translate-x-[calc(100%+1rem)]",
            wide ? "sm:max-w-2xl" : "sm:max-w-md"
          )}
        >
          {shown && (
            <>
              <div className="flex items-start gap-4 p-6 pb-4">
                {icon?.(shown)}
                <div className="grid min-w-0 flex-1 grid-cols-1 gap-0.5">
                  <DialogPrimitive.Title className="font-display text-2xl leading-8 font-semibold tracking-tight [overflow-wrap:anywhere]">
                    {title(shown)}
                  </DialogPrimitive.Title>
                  {detail && (
                    <div className="text-sm text-muted-foreground">
                      {detail(shown)}
                    </div>
                  )}
                </div>
                <DialogPrimitive.Close
                  render={
                    <Button
                      variant="secondary"
                      size="icon-sm"
                      aria-label="Close"
                    />
                  }
                >
                  <XIcon />
                </DialogPrimitive.Close>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
                {children(shown)}
              </div>
              {footer && (
                <div className="flex flex-wrap gap-2 px-6 pt-2 pb-6">
                  {footer(shown)}
                </div>
              )}
            </>
          )}
        </DialogPrimitive.Popup>
      </DialogPortal>
    </DialogPrimitive.Root>
  )
}

/** Names on the left, what they are on the right. */
export function Facts({
  rows,
}: {
  rows: ([label: ReactNode, value: ReactNode] | false | null | undefined)[]
}) {
  return (
    <dl className="divide-y rounded-3xl bg-foreground/[0.04] px-4">
      {rows.map(
        (r, i) =>
          r && (
            <div
              key={typeof r[0] === "string" ? r[0] : i}
              className="flex min-h-12 items-center justify-between gap-6 py-2.5"
            >
              <dt className="shrink-0 text-muted-foreground">{r[0]}</dt>
              <dd className="min-w-0 text-right font-medium [overflow-wrap:anywhere] tabular-nums">
                {r[1]}
              </dd>
            </div>
          )
      )}
    </dl>
  )
}
