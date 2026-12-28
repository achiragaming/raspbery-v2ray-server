import type { Icon } from "@/components/icons"
import { Round } from "@/components/panel"
import { Switch } from "@/components/ui/switch"

export function SwitchRow({
  icon,
  title,
  text,
  on,
  busy,
  onChange,
}: {
  icon: Icon
  title: string
  text: string
  on: boolean
  busy: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <li>
      <label className="flex cursor-pointer items-center gap-4 px-6 py-4 transition-colors hover:bg-foreground/[0.03]">
        <Round icon={icon} on={on} />
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="text-sm font-medium">{title}</span>
          <span className="text-[13px] text-pretty text-muted-foreground">
            {text}
          </span>
        </span>
        <Switch
          aria-label={title}
          checked={on}
          disabled={busy}
          onCheckedChange={onChange}
        />
      </label>
    </li>
  )
}
