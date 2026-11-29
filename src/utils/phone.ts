/**
 * Phone numbers are stored as the person typed them ('01022538758', '+20 102 053 7091').
 * These helpers turn one into a call or chat link without guessing a country code.
 */

export function phoneDigits(phone: string | null | undefined): string {
  return (phone ?? '').replace(/[^0-9]/g, '')
}

/** `tel:` link for the number. Null when there is nothing to dial. */
export function telHref(phone: string | null | undefined): string | null {
  const digits = phoneDigits(phone)
  return digits.length >= 7 ? `tel:${digits}` : null
}

/**
 * WhatsApp link, only for numbers that already carry a country code ('+' or '00').
 * A local number is never guessed into a country: a wrong guess messages a stranger.
 */
export function whatsappHref(phone: string | null | undefined): string | null {
  const raw = (phone ?? '').trim()
  if (!raw.startsWith('+') && !raw.startsWith('00')) return null
  const digits = phoneDigits(raw).replace(/^00/, '')
  return digits.length >= 10 ? `https://wa.me/${digits}` : null
}
