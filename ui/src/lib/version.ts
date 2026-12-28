const mine = import.meta.env.SSR
  ? ""
  : new URL(
      document.querySelector<HTMLLinkElement>("link[rel=stylesheet]")!.href
    ).pathname

/** Reload when the dashboard was updated while this page was open. */
export async function reloadIfOld() {
  if (import.meta.env.DEV) return false
  try {
    const page = await (await fetch("/", { cache: "no-store" })).text()
    if (!page.includes("/assets/") || page.includes(mine)) return false
  } catch {
    return false
  }
  location.reload()
  return true
}
