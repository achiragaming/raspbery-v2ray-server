import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { EyeIcon, EyeOffIcon } from "@/components/icons"

type Props = {
  kind: "line" | "group"
  name: string
  label?: string
  detail?: string
}

export function PublicIp({ kind, name, label = name, detail }: Props) {
  const [visible, setVisible] = useState(false)
  const action = (visible ? "Hide" : "Show") + " public IP for " + name
  return (
    <button
      type="button"
      title={action}
      aria-label={action}
      aria-expanded={visible}
      className="grid w-full max-w-full min-w-0 cursor-pointer text-left hover:text-foreground"
      onClick={() => setVisible(!visible)}
    >
      <span className="flex min-w-0 items-center gap-2 font-medium">
        <span className="truncate">{label}</span>
        {visible ? (
          <EyeOffIcon className="shrink-0" />
        ) : (
          <EyeIcon className="shrink-0 text-muted-foreground" />
        )}
      </span>
      <span
        aria-live="polite"
        className="truncate text-xs leading-4 font-normal text-muted-foreground tabular-nums"
      >
        {visible ? <Address kind={kind} name={name} /> : detail}
      </span>
    </button>
  )
}

// Unmount on hide so the next reveal checks the current route again.
function Address({ kind, name }: Props) {
  const { data, error } = useQuery({
    queryKey: ["public-ip", kind, name],
    queryFn: () =>
      api<{ address: string }>("/public-ip", "POST", { [kind]: name }),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: 60000,
  })
  return error ? "IP unavailable" : (data?.address ?? "Checking IP...")
}
