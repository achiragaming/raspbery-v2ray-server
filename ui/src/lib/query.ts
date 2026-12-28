import {
  useQuery as useReactQuery,
  type QueryKey,
  type UseQueryOptions,
  type UseQueryResult,
} from "@tanstack/react-query"
import { createContext, useContext } from "react"
import samples from "@/lib/samples.json"

/** Inside a skeleton, every query answers with a sample. */
export const Sampling = createContext(false)

/** An answer of the right shape. Only the size of what it says is ever seen. */
function sampleOf(key: string) {
  const path = key.split("?")[0].replace(/^devices\/[^/]+\//, "devices/*/")
  return (samples as Record<string, unknown>)[path]
}

/** TanStack's `useQuery`, which also knows what the answer will look like. */
export function useQuery<
  T = unknown,
  E = Error,
  D = T,
  K extends QueryKey = QueryKey,
>(options: UseQueryOptions<T, E, D, K>): UseQueryResult<D, E> & { sample?: D } {
  const sampling = useContext(Sampling)
  const result = useReactQuery(
    sampling ? { ...options, enabled: false } : options
  )
  const sample = sampleOf(String(options.queryKey[0])) as D | undefined
  return (
    sampling
      ? { ...result, data: sample, error: null, sample }
      : Object.assign(result, { sample })
  ) as UseQueryResult<D, E> & { sample?: D }
}
