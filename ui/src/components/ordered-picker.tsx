import { ArrowDownIcon, ArrowUpIcon, XIcon } from "@/components/icons"
import { OptionSelect } from "@/components/option-select"
import { Button } from "@/components/ui/button"
import { targetName } from "@/lib/format"

export function move<T>(list: T[], from: number, to: number) {
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

export function OrderedPicker({
  value,
  onChange,
  options,
  add,
}: {
  value: string[]
  onChange: (v: string[]) => void
  options: string[]
  add: string
}) {
  const left = options.filter((o) => !value.includes(o))
  return (
    <div className="grid gap-2">
      {value.length > 0 && (
        <ol className="divide-y rounded-3xl bg-foreground/[0.04]">
          {value.map((name, i) => (
            <li
              key={name}
              className="flex h-12 items-center gap-1 pr-2 pl-4 text-sm"
            >
              <span className="w-5 text-muted-foreground tabular-nums">
                {i + 1}
              </span>
              <span className="flex-1 truncate">{targetName(name)}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Move ${name} up`}
                disabled={!i}
                onClick={() => onChange(move(value, i, i - 1))}
              >
                <ArrowUpIcon />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Move ${name} down`}
                disabled={i === value.length - 1}
                onClick={() => onChange(move(value, i, i + 1))}
              >
                <ArrowDownIcon />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${name}`}
                onClick={() => onChange(value.filter((n) => n !== name))}
              >
                <XIcon />
              </Button>
            </li>
          ))}
        </ol>
      )}
      {left.length > 0 && (
        <OptionSelect
          label={add}
          className="w-full"
          value=""
          onChange={(name) => name && onChange([...value, name])}
          options={[
            { value: "", label: add },
            ...left.map((o) => ({ value: o, label: targetName(o) })),
          ]}
        />
      )}
    </div>
  )
}
