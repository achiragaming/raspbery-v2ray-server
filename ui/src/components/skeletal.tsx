import type { ReactNode } from "react"
import { Sampling } from "@/lib/query"

/** The real thing with sample data, drawn as grey shapes. So it always looks like what is about to come. */
export function Skeletal({ children }: { children: ReactNode }) {
  return (
    <Sampling value={true}>
      <div className="skeleton contents" inert aria-hidden>
        {children}
      </div>
    </Sampling>
  )
}
