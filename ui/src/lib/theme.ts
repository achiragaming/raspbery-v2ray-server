import { useSyncExternalStore } from "react"

export type Theme = "system" | "light" | "dark"

const media = import.meta.env.SSR
  ? undefined
  : matchMedia("(prefers-color-scheme: dark)")
const listeners = new Set<() => void>()

function read(): Theme {
  try {
    const saved = localStorage.getItem("theme")
    return saved === "light" || saved === "dark" ? saved : "system"
  } catch {
    return "system"
  }
}

let theme = read()

/** All colors change at once, in one frame. */
export function applyTheme() {
  const { classList } = document.documentElement
  const dark = theme === "dark" || (theme === "system" && media!.matches)
  if (classList.contains("dark") === dark) return
  classList.add("theme-change")
  classList.toggle("dark", dark)
  // Reading a style applies the colors while nothing is allowed to fade.
  void getComputedStyle(document.body).color
  requestAnimationFrame(() =>
    requestAnimationFrame(() => classList.remove("theme-change"))
  )
}
media?.addEventListener("change", applyTheme)

function setTheme(next: Theme) {
  theme = next
  try {
    localStorage.setItem("theme", next)
  } catch {
    // Private windows can refuse storage; the choice then lasts until reload.
  }
  applyTheme()
  listeners.forEach((run) => run())
}

export function useTheme() {
  const value = useSyncExternalStore(
    (run) => {
      listeners.add(run)
      return () => listeners.delete(run)
    },
    () => theme,
    () => "system" as const
  )
  return { theme: value, setTheme }
}
