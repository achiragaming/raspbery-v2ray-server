import { useMutation } from "@tanstack/react-query"
import { toast } from "sonner"
import { api, type Addresses, type Places } from "@/lib/api"

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** Change addresses. The dashboard starts over with them, so this follows it to where it went. */
export const useMove = (a: Addresses) =>
  useMutation({
    mutationFn: async (next: Places) => {
      await api("/addresses", "PUT", next)
      await pause(3000)
      const { hostname } = location
      if (hostname === a.now.web && next.web !== a.now.web)
        location.href = location.href.replace(hostname, next.web)
      else location.reload()
      await pause(10_000)
    },
    onError: (error) => toast.error(error.message),
  })
