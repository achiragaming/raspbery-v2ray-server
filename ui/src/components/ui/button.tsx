import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-full border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-[background-color,border-color,color,box-shadow,scale,opacity] duration-300 ease-fluid outline-none select-none focus-visible:shadow-[0_0_0_4px_color-mix(in_srgb,var(--ring)_25%,transparent)] active:scale-[0.96] disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/85",
        lime: "bg-lime text-lime-foreground hover:bg-lime/85",
        outline:
          "border-input bg-foreground/[0.04] hover:bg-foreground/10 aria-expanded:bg-foreground/10",
        secondary:
          "bg-foreground/[0.08] hover:bg-foreground/[0.14] aria-expanded:bg-foreground/[0.14]",
        ghost: "hover:bg-foreground/10 aria-expanded:bg-foreground/10",
        destructive:
          "bg-destructive/12 text-destructive hover:bg-destructive/20",
        link: "underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 gap-2 px-4.5",
        xs: "h-6 gap-1 px-2.5 text-xs [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 px-3.5 text-[13px] [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-12 gap-2 px-6",
        icon: "size-10",
        "icon-xs": "size-6 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-8",
        "icon-lg": "size-12 [&_svg:not([class*='size-'])]:size-5",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
