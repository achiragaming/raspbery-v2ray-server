import { CheckIcon, type Icon } from "@/components/icons"
import { cn } from "@/lib/utils"

/** One of a few ways to do something, each with a line about it. */
export function Choices<T extends string>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; icon: Icon; title: string; text: string }[]
  disabled?: boolean
  onChange: (value: T) => void
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="grid gap-3 sm:grid-cols-2"
    >
      {options.map(({ value: v, icon: Icon, title, text }) => {
        const on = v === value
        return (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => !on && onChange(v)}
            className={cn(
              "flex items-start gap-3 rounded-xl border p-4 text-left outline-none hover:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
              on && "border-primary bg-muted/50 hover:border-primary"
            )}
          >
            <Icon className="mt-0.5 size-5 shrink-0" />
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span className="text-sm font-medium">{title}</span>
              <span className="text-[13px] text-pretty text-muted-foreground">
                {text}
              </span>
            </span>
            <CheckIcon className={cn("size-4 shrink-0", !on && "invisible")} />
          </button>
        )
      })}
    </div>
  )
}
