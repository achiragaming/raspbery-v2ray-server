import { cn } from "@/lib/utils"

export function Segments<T extends string | number>({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: T
  onChange: (v: T) => void
  options: [T, string][]
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex min-h-8 flex-wrap rounded-2xl bg-muted p-0.5"
    >
      {options.map(([v, name]) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === value}
          onClick={() => onChange(v)}
          className={cn(
            "h-7 rounded-full px-3 text-[13px] font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
            v === value &&
              "bg-primary text-primary-foreground hover:text-primary-foreground"
          )}
        >
          {name}
        </button>
      ))}
    </div>
  )
}
