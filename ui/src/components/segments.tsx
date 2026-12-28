import { Glide } from "@/components/ui/glide"
import { cn } from "@/lib/utils"

/** One of a few, with a pill that glides to the chosen one. */
export function Segments<T extends string | number>({
  label,
  value,
  onChange,
  options,
  className,
}: {
  label: string
  value: T
  onChange: (v: T) => void
  options: [T, string][]
  className?: string
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "relative isolate flex h-10 max-w-full [scrollbar-width:none] overflow-x-auto rounded-full bg-foreground/[0.07] p-1",
        className
      )}
    >
      <Glide
        on="[aria-pressed=true]"
        className="-z-10 rounded-full bg-primary shadow-sm"
      />
      {options.map(([v, name]) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === value}
          onClick={() => onChange(v)}
          className="h-8 flex-1 rounded-full px-3.5 text-[13px] font-medium whitespace-nowrap text-muted-foreground transition-colors duration-300 outline-none hover:text-foreground focus-visible:text-foreground focus-visible:underline aria-pressed:text-primary-foreground"
        >
          {name}
        </button>
      ))}
    </div>
  )
}
