import { MoreHorizontalIcon } from "@/components/icons"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

type Item =
  | { label: string; run: () => void; danger?: boolean; disabled?: boolean }
  | false

export function RowMenu({ label, items }: { label: string; items: Item[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Actions for ${label}`}
          />
        }
      >
        <MoreHorizontalIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        {items.map(
          (item) =>
            item && (
              <DropdownMenuItem
                key={item.label}
                onClick={item.run}
                disabled={item.disabled}
                variant={item.danger ? "destructive" : "default"}
              >
                {item.label}
              </DropdownMenuItem>
            )
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
