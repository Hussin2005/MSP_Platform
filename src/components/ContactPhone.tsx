import { telHref, whatsappHref } from '@/utils/phone'

/** A phone number ready to act on: tap to call, plus WhatsApp when the number has a country code. */
export function ContactPhone({ phone }: { phone: string | null }) {
  const tel = telHref(phone)
  if (!phone || !tel) return <span className="text-fg-muted">-</span>
  const whatsapp = whatsappHref(phone)
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <a className="text-brand hover:underline" href={tel} dir="ltr">{phone}</a>
      {whatsapp && (
        <a className="text-xs text-fg-muted underline-offset-2 hover:text-brand hover:underline" href={whatsapp} target="_blank" rel="noreferrer">
          WhatsApp
        </a>
      )}
    </span>
  )
}
