import { QueryClientProvider } from "@tanstack/react-query"
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router"
import { renderToString } from "react-dom/server"
import { makeRouter, paths } from "@/app"
import { ConfirmProvider } from "@/components/confirm"
import { client } from "@/lib/api"

export { paths }

/** A page as it looks before it has any data. */
export async function render(path: string) {
  const router = makeRouter(createMemoryHistory({ initialEntries: [path] }))
  await router.load()
  return renderToString(
    <QueryClientProvider client={client}>
      <ConfirmProvider>
        <RouterProvider router={router} />
      </ConfirmProvider>
    </QueryClientProvider>
  )
}
