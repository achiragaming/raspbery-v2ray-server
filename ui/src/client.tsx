import { StartClient } from "@tanstack/react-start/client"
import { StrictMode, startTransition } from "react"
import { hydrateRoot } from "react-dom/client"
import { client, queries } from "@/lib/api"
import { startStream } from "@/lib/stream"
import { applyTheme } from "@/lib/theme"
import { getRouter } from "@/router"

applyTheme()
startStream(client)

/** What the page needs, fetched before React takes over the prebuilt one. */
const prepare = async () => {
  const me = await client.ensureQueryData(queries.me).catch(() => null)
  if (!me?.signed_in || !me.installed) return
  const [routes, params] = getRouter().getMatchedRoutes(location.pathname)
  await Promise.all(
    routes.map((r) =>
      (
        r.options.loader as ((to: { params: unknown }) => unknown) | undefined
      )?.({ params })
    )
  )
}

// Text would change width if the font arrived after the first paint.
await Promise.race([
  Promise.all([document.fonts.load("1em 'Geist Variable'"), prepare()]),
  new Promise((done) => setTimeout(done, 2000)),
])

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <StartClient />
    </StrictMode>
  )
})
