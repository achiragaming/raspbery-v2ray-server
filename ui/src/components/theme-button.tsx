import { useId } from "react"
import { Button } from "@/components/ui/button"
import { useTheme, type Theme } from "@/lib/theme"

const NEXT: Record<Theme, Theme> = {
  system: "light",
  light: "dark",
  dark: "system",
}
const RAYS = [0, 45, 90, 135, 180, 225, 270, 315]
const move = "transition-all duration-700 ease-fluid"

/** A sun that a shadow turns into a moon. Half of each while the device decides. */
export function ThemeButton() {
  const { theme, setTheme } = useTheme()
  const id = useId()
  const sun = theme === "light"
  const shade = { system: 12, light: 26, dark: 16 }[theme]
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={`Theme: ${theme}`}
      title={`Theme: ${theme}`}
      onClick={() => setTheme(NEXT[theme])}
    >
      <svg viewBox="0 0 24 24" className="size-5!" aria-hidden>
        <mask id={id}>
          <rect width="24" height="24" fill="#fff" />
          {theme === "system" ? (
            <rect x="12" width="12" height="24" fill="#000" />
          ) : (
            <circle
              r="7"
              cy={sun ? 2 : 8}
              cx={shade}
              fill="#000"
              className={move}
            />
          )}
        </mask>
        <circle
          cx="12"
          cy="12"
          r={sun ? 5 : 8}
          fill="currentColor"
          mask={`url(#${id})`}
          className={move}
        />
        <circle
          cx="12"
          cy="12"
          r="8"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          className={move}
          opacity={theme === "system" ? 1 : 0}
        />
        <g
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          className={move}
          style={{
            transformOrigin: "12px 12px",
            transform: sun ? "none" : "rotate(-60deg) scale(0.4)",
            opacity: sun ? 1 : 0,
          }}
        >
          {RAYS.map((r) => (
            <path key={r} d="M12 1.8v2.2" transform={`rotate(${r} 12 12)`} />
          ))}
        </g>
      </svg>
    </Button>
  )
}
