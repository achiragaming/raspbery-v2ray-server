import { api, client } from "@/lib/api"

/** Show a page once its data is there, so nothing moves afterwards. A service that is down must not hold it up for long. */
export const load = (needs: { queryKey: string[] }[]) => async () => {
  if (import.meta.env.SSR) return
  const all = needs.map(({ queryKey }) =>
    client.ensureQueryData({
      queryKey,
      queryFn: () => api(`/${queryKey[0]}`),
      retry: false,
    })
  )
  await Promise.race([
    Promise.allSettled(all),
    new Promise((done) => setTimeout(done, 1500)),
  ])
}
