import { toast } from "sonner"

/** Browsers offer the clipboard only on secure pages, and at home this isn't one. */
export async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value)
  } catch {
    const field = document.createElement("textarea")
    field.value = value
    document.body.append(field)
    field.select()
    document.execCommand("copy")
    field.remove()
  }
  toast.success("Copied")
}
