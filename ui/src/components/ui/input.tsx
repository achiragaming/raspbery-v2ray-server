import {
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
} from "react"
import {
  EyeIcon,
  EyeOffIcon,
  MinusIcon,
  PlusIcon,
  SearchIcon,
  XIcon,
} from "@/components/icons"
import { Caret } from "@/components/ui/caret"
import { cn } from "@/lib/utils"

/** The look every field shares. */
export const fieldBox =
  "relative flex min-w-0 border border-input bg-foreground/[0.035] transition-[border-color,background-color,box-shadow] duration-300 ease-fluid hover:bg-foreground/[0.06] has-[:focus-visible]:border-ring has-[:focus-visible]:bg-foreground/[0.02] has-[:focus-visible]:shadow-[0_0_0_4px_color-mix(in_srgb,var(--ring)_18%,transparent)] has-[:disabled]:pointer-events-none has-[:disabled]:opacity-50 has-[[aria-invalid=true]]:border-destructive"

const inner =
  "grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground outline-none transition-[color,background-color,scale] hover:bg-foreground/10 hover:text-foreground focus-visible:bg-foreground/10 active:scale-90"

/** Changes a field like typing does, so React and forms hear about it. */
function type(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )!.set!.call(input, value)
  input.dispatchEvent(new Event("input", { bubbles: true }))
}

type Limits = { min?: number; max?: number; whole: boolean }

function problem(value: string, { min, max, whole }: Limits) {
  if (!value.trim()) return ""
  const n = Number(value)
  if (Number.isNaN(n)) return "Type a number"
  if (whole && !Number.isInteger(n)) return "Type a whole number"
  if (min !== undefined && n < min) return `At least ${min}`
  if (max !== undefined && n > max) return `At most ${max}`
  return ""
}

/** One line of text, a password, a search or a number. `className` is for the box around it. */
export function Input({
  className,
  type: kind = "text",
  min,
  max,
  step,
  ...props
}: ComponentPropsWithoutRef<"input">) {
  const field = useRef<HTMLInputElement>(null)
  const [visible, setVisible] = useState(false)
  const [filled, setFilled] = useState(false)
  const number = kind === "number"
  const search = kind === "search"
  const password = kind === "password"
  const by = step === undefined || step === "any" ? 1 : Number(step)
  const low = min === undefined ? undefined : Number(min)
  const high = max === undefined ? undefined : Number(max)
  const whole = number && step !== "any" && Number.isInteger(by)

  useEffect(() => {
    if (!number) return
    const input = field.current!
    // The browser can't tell where the caret is in its own number fields, so this one checks by itself.
    const check = () =>
      input.setCustomValidity(
        problem(input.value, { min: low, max: high, whole })
      )
    check()
    input.addEventListener("input", check)
    return () => input.removeEventListener("input", check)
  }, [number, low, high, whole])

  const move = (direction: 1 | -1) => {
    const input = field.current!
    const next = (Number(input.value) || 0) + direction * by
    type(
      input,
      String(Math.min(high ?? Infinity, Math.max(low ?? -Infinity, next)))
    )
  }
  return (
    <span
      data-slot="input"
      className={cn(
        fieldBox,
        "h-10 w-full items-center rounded-full",
        className
      )}
    >
      {search && (
        <SearchIcon className="pointer-events-none ml-3.5 size-4 shrink-0 text-muted-foreground" />
      )}
      <input
        ref={field}
        type={
          number || (password && visible) ? "text" : search ? "search" : kind
        }
        inputMode={number ? (whole ? "numeric" : "decimal") : undefined}
        {...props}
        onChange={(event) => {
          setFilled(!!event.target.value)
          props.onChange?.(event)
        }}
        onKeyDown={(event) => {
          props.onKeyDown?.(event)
          if (!number || !["ArrowUp", "ArrowDown"].includes(event.key)) return
          event.preventDefault()
          move(event.key === "ArrowUp" ? 1 : -1)
        }}
        className={cn(
          "h-full w-full min-w-0 flex-1 rounded-full bg-transparent px-4 text-base outline-none placeholder:text-muted-foreground placeholder:transition-opacity placeholder:duration-300 focus:placeholder:opacity-50 md:text-sm",
          search && "pl-2.5",
          number && "tabular-nums"
        )}
      />
      <Caret field={field} />
      {password && !props.readOnly && (
        <button
          type="button"
          className={cn(inner, "mr-1.5")}
          aria-label={visible ? "Hide password" : "Show password"}
          onClick={() => {
            setVisible(!visible)
            field.current!.focus()
          }}
        >
          {visible ? (
            <EyeOffIcon className="size-4" />
          ) : (
            <EyeIcon className="size-4" />
          )}
        </button>
      )}
      {search && (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Clear"
          className={cn(
            inner,
            "mr-1.5 duration-200",
            !(props.value === undefined ? filled : props.value) &&
              "pointer-events-none scale-50 opacity-0"
          )}
          onClick={() => {
            type(field.current!, "")
            field.current!.focus()
          }}
        >
          <XIcon className="size-3.5" />
        </button>
      )}
      {number && !props.readOnly && (
        <span className="mr-1.5 flex shrink-0">
          <button
            type="button"
            tabIndex={-1}
            aria-label="Less"
            className={inner}
            onClick={() => move(-1)}
          >
            <MinusIcon className="size-3.5" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label="More"
            className={inner}
            onClick={() => move(1)}
          >
            <PlusIcon className="size-3.5" />
          </button>
        </span>
      )}
    </span>
  )
}
