import { Switch as SwitchPrimitive } from "@base-ui/react/switch"
import { cn } from "@/lib/utils"

/** The knob stretches under the finger and springs over. */
export function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "group/switch relative inline-flex h-6 w-11 shrink-0 items-center rounded-full p-[3px] transition-[background-color,box-shadow] duration-300 outline-none after:absolute after:-inset-2 focus-visible:shadow-[0_0_0_4px_color-mix(in_srgb,var(--ring)_25%,transparent)] data-checked:bg-lime data-unchecked:bg-foreground/15 data-disabled:cursor-not-allowed data-disabled:opacity-50",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-[translate,width,background-color] duration-500 ease-spring group-active/switch:w-[23px] data-checked:translate-x-5 data-checked:bg-lime-foreground group-active/switch:data-checked:translate-x-[15px]"
      />
    </SwitchPrimitive.Root>
  )
}
