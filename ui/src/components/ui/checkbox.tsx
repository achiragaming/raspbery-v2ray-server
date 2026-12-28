import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox"
import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/** The tick draws itself. */
export function Checkbox({
  className,
  ...props
}: CheckboxPrimitive.Root.Props) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "group/check relative grid size-5 shrink-0 place-items-center rounded-[7px] border border-input transition-[background-color,border-color,scale,box-shadow] duration-200 outline-none after:absolute after:-inset-2 focus-visible:shadow-[0_0_0_4px_color-mix(in_srgb,var(--ring)_25%,transparent)] active:scale-90 data-checked:border-lime data-checked:bg-lime data-checked:text-lime-foreground data-disabled:opacity-50",
        className
      )}
      {...props}
    >
      <svg viewBox="0 0 16 16" className="size-3.5" fill="none" aria-hidden>
        <path
          d="M3 8.5 6.6 12 13 4.5"
          pathLength={1}
          stroke="currentColor"
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={1}
          className="opacity-0 transition-[stroke-dashoffset] duration-300 ease-fluid [stroke-dashoffset:1] group-data-checked/check:opacity-100 group-data-checked/check:[stroke-dashoffset:0]"
        />
      </svg>
    </CheckboxPrimitive.Root>
  )
}

/** A checkbox as a pill, for picking some of a few. */
export function CheckChip({
  children,
  ...props
}: CheckboxPrimitive.Root.Props & { children: ReactNode }) {
  return (
    <label className="flex h-10 min-w-0 cursor-pointer items-center gap-2.5 rounded-full border border-input pr-4 pl-2.5 text-sm transition-[background-color,border-color,color] duration-300 select-none hover:bg-foreground/5 has-data-checked:border-transparent has-data-checked:bg-lime-soft has-data-checked:text-lime-text">
      <Checkbox className="rounded-full" {...props} />
      {children}
    </label>
  )
}
