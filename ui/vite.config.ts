import tailwindcss from "@tailwindcss/vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [
    tailwindcss(),
    // Every page becomes an HTML file, and `_shell.html` serves the ones with an address in their path.
    tanstackStart({
      spa: { enabled: true, maskPath: "/pihole/devices/shell" },
      prerender: {
        enabled: true,
        autoSubfolderIndex: false,
        autoStaticPathsDiscovery: true,
        crawlLinks: false,
        failOnError: true,
      },
    }),
    react(),
  ],
  server: {
    proxy: { "/api": process.env.GATEWAY ?? "http://127.0.0.1:18088" },
  },
  resolve: { tsconfigPaths: true },
})
