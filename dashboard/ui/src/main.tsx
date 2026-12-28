import { QueryClientProvider } from "@tanstack/react-query"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "./index.css"
import { App, router } from "@/app"
import { ConfirmProvider } from "@/components/confirm"
import { Toaster } from "@/components/ui/sonner"
import { client, queries } from "@/lib/api"
import { startStream } from "@/lib/stream"
import { applyTheme } from "@/lib/theme"

applyTheme()
startStream(client)

/** The prebuilt page stays until the real one is complete, so the two swap in one step. */
const prepare = async () => {
  const me = await client.ensureQueryData(queries.me).catch(() => null)
  if (me?.signed_in && me.installed) await router.load()
}

// Text would change width if the font arrived after the first paint.
await Promise.race([
  Promise.all([document.fonts.load("1em 'Geist Variable'"), prepare()]),
  new Promise((done) => setTimeout(done, 2000)),
])

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <ConfirmProvider>
        <App />
      </ConfirmProvider>
      <Toaster position="bottom-right" />
    </QueryClientProvider>
  </StrictMode>
)
