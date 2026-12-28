import { EyeIcon, EyeOffIcon } from "@/components/icons"
import { Round } from "@/components/panel"
import { Facts, Sheet } from "@/components/ui/sheet"
import type { Overview, Place } from "@/lib/api"

const countries = new Intl.DisplayNames("en", { type: "region" })

export function where({ city, country }: Place) {
  const name = /^[A-Z]{2}$/.test(country) ? countries.of(country) : ""
  return [city !== name && city, name].filter(Boolean).join(", ") || "Unknown"
}

/** Whether websites see something else than the address of this home. */
export const isHidden = ({ exit: { seen, home } }: Overview) =>
  !!seen && seen.address !== home?.address

/** What websites see of you when you use the VPN. */
export function ExitDetails({
  o,
  open,
  onClose,
}: {
  o: Overview
  open: boolean
  onClose: () => void
}) {
  return (
    <Sheet
      item={open ? o : null}
      onClose={onClose}
      icon={(o) => (
        <Round icon={isHidden(o) ? EyeOffIcon : EyeIcon} on={isHidden(o)} />
      )}
      title={(o) =>
        isHidden(o) ? "Your address is hidden" : "Your address isn't hidden"
      }
    >
      {({ exit: { seen, home }, active }) => (
        <Facts
          rows={[
            ["Websites see", seen?.address ?? "–"],
            ["Location", seen ? where(seen) : "–"],
            ["Provider", seen?.provider || "–"],
            ["VPN server", active ?? "–"],
            ["Your own address", home?.address ?? "–"],
            home && ["Your own location", where(home)],
          ]}
        />
      )}
    </Sheet>
  )
}
