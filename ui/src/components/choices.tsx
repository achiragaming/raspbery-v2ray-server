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
              "flex items-start gap-3.5 rounded-3xl border p-4 text-left transition-[background-color,border-color,scale] duration-300 ease-fluid outline-none hover:bg-foreground/5 focus-visible:border-ring active:scale-[0.98] disabled:opacity-60",
              on && "border-transparent bg-lime-soft hover:bg-lime-soft"
            )}
          >
            <span
              className={cn(
                "grid size-10 shrink-0 place-items-center rounded-full bg-foreground/[0.07] transition-colors duration-300",
                on && "bg-lime text-lime-foreground"
              )}
            >
              <Icon className="size-5" />
            </span>
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span className="text-sm font-medium">{title}</span>
              <span className="text-[13px] text-pretty text-muted-foreground">
                {text}
              </span>
            </span>
            <CheckIcon
              className={cn(
                "size-4 shrink-0 text-lime-text transition-[scale,opacity] duration-300 ease-spring",
                !on && "scale-0 opacity-0"
              )}
            />
          </button>
        )
      })}
    </div>
  )
}
