import { useRef, type ComponentPropsWithoutRef } from "react"
import { Caret } from "@/components/ui/caret"
import { fieldBox } from "@/components/ui/input"
import { cn } from "@/lib/utils"

/** Several lines, which grow with the text. `className` is for the box around them. */
export function Textarea({
  className,
  ...props
}: ComponentPropsWithoutRef<"textarea">) {
  const field = useRef<HTMLTextAreaElement>(null)
  return (
    <span
      data-slot="textarea"
      className={cn(
        fieldBox,
        "w-full overflow-hidden rounded-[1.25rem]",
        className
      )}
    >
      <textarea
        ref={field}
        {...props}
        className="field-sizing-content max-h-72 min-h-16 w-full resize-none bg-transparent px-4 py-3 [font-family:inherit] text-base leading-6 outline-none placeholder:text-muted-foreground placeholder:transition-opacity placeholder:duration-300 focus:placeholder:opacity-50 md:text-[13px]"
      />
      <Caret field={field} />
    </span>
  )
}
