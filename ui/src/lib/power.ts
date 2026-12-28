import { useConfirm } from "@/components/confirm"
import { useAction } from "@/lib/api"

export const POWER = {
  reboot: {
    title: "Restart the machine?",
    body: "All devices lose internet access for a minute or two.",
    action: "Restart",
    done: "Restarting",
  },
  poweroff: {
    title: "Shut down the machine?",
    body: "All devices lose internet access until someone turns it on again.",
    action: "Shut down",
    done: "Shutting down",
  },
}

export function usePower() {
  const confirm = useConfirm()
  const { mutate } = useAction()
  return async (what: keyof typeof POWER) => {
    const { title, body, action, done } = POWER[what]
    if (await confirm({ title, body, action }))
      mutate({ path: `/power/${what}`, done })
  }
}
