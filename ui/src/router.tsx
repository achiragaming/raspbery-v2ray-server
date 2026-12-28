import { createRouter } from "@tanstack/react-router"
import { Broken } from "@/components/broken"
import { routeTree } from "./routeTree.gen"

export const getRouter = () =>
  createRouter({
    routeTree,
    scrollRestoration: true,
    scrollToTopSelectors: ["#page"],
    defaultErrorComponent: Broken,
    defaultViewTransition: true,
    defaultPreload: "intent",
    defaultPreloadStaleTime: 2000,
    defaultPendingMs: 1500,
  })

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
