// Runs before the first paint, so a dark page never starts out white.
;(() => {
  let theme = null
  let signedIn = false
  try {
    theme = localStorage.getItem("theme")
    signedIn = localStorage.getItem("signed-in") === "yes"
  } catch {
    // Private windows can refuse storage.
  }
  const dark =
    theme === "dark" ||
    (theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches)
  document.documentElement.classList.toggle("dark", dark)
  document.documentElement.classList.toggle("signed-in", signedIn)
})()
