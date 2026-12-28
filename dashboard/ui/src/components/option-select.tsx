import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { targetName } from "@/lib/format"

type Option = { value: string; label: string }

export function OptionSelect({
  value,
  onChange,
  options,
  label,
  className,
  disabled,
}: {
  value: string
  onChange: (value: string) => void
  options: Option[]
  label: string
  className?: string
  disabled?: boolean
}) {
  return (
    <Select
      items={options}
      value={value}
      onValueChange={(v) => v !== null && v !== value && onChange(v)}
      disabled={disabled}
    >
      <SelectTrigger aria-label={label} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export const targetOptions = (targets: string[]) =>
  targets.map((value) => ({ value, label: targetName(value) }))
