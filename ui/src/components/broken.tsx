import { useEffect } from "react"
import { Blank } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { reloadIfOld } from "@/lib/version"

export function Broken({ error }: { error: unknown }) {
  useEffect(() => void reloadIfOld(), [])
  return (
    <Blank>
      <p className="mb-4">
        This page didn&apos;t load:{" "}
        {error instanceof Error ? error.message : String(error)}
      </p>
      <Button variant="outline" onClick={() => location.reload()}>
        Reload
      </Button>
    </Blank>
  )
}
