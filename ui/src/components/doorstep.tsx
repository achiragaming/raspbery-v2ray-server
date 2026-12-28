import type { ReactNode } from "react"
import { Island } from "@/components/island"
import { Logo } from "@/components/shell"
import { Smoke } from "@/components/smoke"

/** What stands before the dashboard: signing in, and the first run. */
export function Doorstep({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh grid-cols-[minmax(0,1fr)] p-2 lg:grid-cols-2">
      <div className="relative flex min-h-52 items-center justify-center overflow-hidden rounded-[2rem] hero lg:min-h-0">
        <Smoke speed={0.2} />
        <span className="absolute top-6 left-6 z-10 flex items-center gap-2.5 font-display text-lg font-semibold">
          <Logo />
          Gateway
        </span>
        <Island
          mood="good"
          mbps={8}
          className="relative size-[min(88%,38rem)] max-lg:my-4 max-lg:size-64"
        />
      </div>
      <div className="grid place-content-center px-4 py-10">{children}</div>
    </main>
  )
}
