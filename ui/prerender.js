// Writes every page's layout into its own HTML file, so it shows before any script or data has arrived.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { paths, render } from "./dist-ssr/prerender.js"

const page = readFileSync("dist/index.html", "utf8")
const place = '<div id="root"></div>'
if (!page.includes(place)) throw new Error("No place for the page")
for (const path of paths) {
  // The router adds a script for scrolling, which the page may not run and the app does itself.
  const html = (await render(path)).replace(/<script[\s\S]*?<\/script>/g, "")
  if (html.length < 2000) throw new Error(`${path} came out empty`)
  const file = `dist/pages/${path.slice(1) || "index"}.html`
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(
    file,
    page.replace(
      place,
      () => `<div id="root"><div class="prebuilt">${html}</div></div>`
    )
  )
}
rmSync("dist-ssr", { recursive: true })
console.log(`${paths.length} pages prebuilt`)
process.exit(0)
