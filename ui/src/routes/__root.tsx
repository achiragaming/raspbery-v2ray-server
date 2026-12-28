import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query"
import {
  createRootRoute,
  HeadContent,
  Navigate,
  Scripts,
} from "@tanstack/react-router"
import {
  useEffect,
  useLayoutEffect,
  useSyncExternalStore,
  type ReactNode,
} from "react"
import { Contact } from "@/components/contact"
import { ConfirmProvider } from "@/components/confirm"
import { Install } from "@/components/install"
import { Shell } from "@/components/shell"
import { SignIn } from "@/components/sign-in"
import { Button } from "@/components/ui/button"
import { Toaster } from "@/components/ui/sonner"
import css from "@/index.css?url"
import { client, queries } from "@/lib/api"
import { Sampling } from "@/lib/query"

/** Without data, like the prebuilt page that React takes over. */
const blank = new QueryClient({
  defaultOptions: { queries: { enabled: false } },
})

const never = () => () => {}

function Document({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}

function remember(signedIn: boolean) {
  try {
    if (signedIn) localStorage.setItem("signed-in", "yes")
    else localStorage.removeItem("signed-in")
  } catch {
    // Private windows can refuse storage.
  }
}

function Gate() {
  const me = useQuery(queries.me)
  const inside = me.data && me.data.signed_in && me.data.installed
  useEffect(() => {
    // Tells theme.js whether to show the prebuilt page next time.
    if (inside !== undefined) remember(inside)
  }, [inside])
  if (inside) return <Shell />
  if (me.data)
    return me.data.signed_in ? <Install /> : <SignIn setup={me.data.setup} />
  if (!me.error) return null
  return (
    <div className="grid min-h-dvh place-content-center justify-items-center gap-4 text-sm">
      {me.error.message}
      <Button variant="secondary" onClick={() => me.refetch()}>
        Try again
      </Button>
    </div>
  )
}

function Root() {
  // Turns true before the browser paints, so the page goes from prebuilt to complete in one step.
  const taken = useSyncExternalStore(
    never,
    () => true,
    () => false
  )
  useLayoutEffect(() => document.documentElement.classList.add("ready"), [])
  return (
    <QueryClientProvider client={taken ? client : blank}>
      <ConfirmProvider>
        {/* Queries stay with the client they started with, so everything starts anew with the real one. */}
        {taken ? (
          <>
            <Gate />
            <Contact />
          </>
        ) : (
          <Sampling value={true}>
            <Shell />
          </Sampling>
        )}
      </ConfirmProvider>
      <Toaster position="bottom-right" />
    </QueryClientProvider>
  )
}

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { title: "Gateway" },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1.0",
      },
      { name: "color-scheme", content: "dark light" },
    ],
    links: [
      { rel: "icon", href: "data:," },
      { rel: "stylesheet", href: css },
    ],
    scripts: [{ src: "/theme.js" }],
  }),
  shellComponent: Document,
  component: Root,
  notFoundComponent: () => <Navigate to="/" replace />,
})
