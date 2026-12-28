import { PauseIcon, PlayIcon } from "@/components/icons"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { queries, useAction, type Blocking } from "@/lib/api"
import { useQuery } from "@/lib/query"

export const blockingQuery = queries.pihole<Blocking>("dns/blocking", 5000)

/** Holds the filter for a while, or brings it back. */
export function BlockingControl() {
  const query = useQuery(blockingQuery)
  const { mutate, isPending } = useAction()
  const set = (blocking: boolean, minutes?: number) =>
    mutate({
      path: "/pihole/dns/blocking",
      body: { blocking, timer: minutes ? minutes * 60 : null },
    })
  const now = query.data
  if (now && now.blocking !== "enabled") {
    const left = now.timer ? ` (${Math.ceil(now.timer / 60)} min left)` : ""
    return (
      <Button variant="lime" disabled={isPending} onClick={() => set(true)}>
        <PlayIcon />
        Resume blocking{left}
      </Button>
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="secondary" disabled={isPending || !now} />}
      >
        <PauseIcon />
        Pause blocking
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        {[5, 30, 60, 240].map((m) => (
          <DropdownMenuItem key={m} onClick={() => set(false, m)}>
            {m < 60 ? `${m} minutes` : `${m / 60} hour${m > 60 ? "s" : ""}`}
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem onClick={() => set(false)}>
          Until I resume it
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
