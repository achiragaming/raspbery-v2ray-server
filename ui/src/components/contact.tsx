import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { WifiOffIcon } from "@/components/icons"
import { ApiError } from "@/lib/api"

/** Says so when the dashboard can't be reached, since the last numbers stay on the page. */
export function Contact() {
  const cache = useQueryClient().getQueryCache()
  const [lost, setLost] = useState(false)
  useEffect(
    () =>
      cache.subscribe((event) => {
        if (event.type !== "updated") return
        if (event.action.type === "error")
          setLost(
            event.action.error instanceof ApiError &&
              event.action.error.status === 0
          )
        if (event.action.type === "success") setLost(false)
      }),
    [cache]
  )
  return (
    <div
      role="status"
      className={
        "fixed inset-x-0 bottom-6 z-50 flex justify-center transition-[opacity,translate] duration-300 max-lg:bottom-24 " +
        (lost ? "" : "pointer-events-none translate-y-4 opacity-0")
      }
    >
      {lost && (
        <span className="flex items-center gap-2 rounded-full bg-destructive px-4 py-2 text-sm font-medium text-white shadow-lg">
          <WifiOffIcon className="size-4" />
          Lost contact with the dashboard. Trying again.
        </span>
      )}
    </div>
  )
}
