import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"
import { useLocale } from "@/lib/locale"

// S9: the Toaster is in the startup chunk, which must not pull in the phrase table (startup JS cap), so its two
// labels keep their own TH/EN pairs, keyed by the UI language.
const NOTIFICATIONS_LABEL = { th: "การแจ้งเตือน", en: "Notifications" } as const
const CLOSE_TOAST_LABEL = { th: "ปิดการแจ้งเตือน", en: "Close notification" } as const

const Toaster = ({ ...props }: ToasterProps) => {
  const locale = useLocale()

  return (
    <Sonner
      // Default until App passes the resolved theme. `{...props}` overrides it.
      theme="light"
      className="toaster group"
      containerAriaLabel={NOTIFICATIONS_LABEL[locale]}
      icons={{
        success: (
          <CircleCheckIcon className="size-4" />
        ),
        info: (
          <InfoIcon className="size-4" />
        ),
        warning: (
          <TriangleAlertIcon className="size-4" />
        ),
        error: (
          <OctagonXIcon className="size-4" />
        ),
        loading: (
          <Loader2Icon className="size-4 animate-spin" />
        ),
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      visibleToasts={3}
      closeButton
      toastOptions={{
        closeButtonAriaLabel: CLOSE_TOAST_LABEL[locale],
        classNames: {
          toast: "cn-toast",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
