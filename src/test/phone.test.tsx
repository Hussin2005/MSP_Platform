import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ContactPhone } from '@/components/ContactPhone'
import { phoneDigits, telHref, whatsappHref } from '@/utils/phone'

describe('phone links', () => {
  it('builds a tel link from a number typed with spaces', () => {
    expect(phoneDigits('+20 102 053 7091')).toBe('201020537091')
    expect(telHref('01022538758')).toBe('tel:01022538758')
    expect(telHref('+20 102 053 7091')).toBe('tel:201020537091')
  })

  it('has no tel link for an empty or too-short number', () => {
    expect(telHref(null)).toBeNull()
    expect(telHref('')).toBeNull()
    expect(telHref('12345')).toBeNull()
  })

  it('only builds a WhatsApp link for numbers that carry a country code', () => {
    expect(whatsappHref('+20 102 053 7091')).toBe('https://wa.me/201020537091')
    expect(whatsappHref('00201020537091')).toBe('https://wa.me/201020537091')
    // A local number is not guessed into a country: a wrong guess would message a stranger.
    expect(whatsappHref('01022538758')).toBeNull()
    expect(whatsappHref(null)).toBeNull()
  })
})

describe('ContactPhone', () => {
  it('shows the number as a call link and adds WhatsApp for an international number', () => {
    render(<ContactPhone phone="+20 102 053 7091" />)
    expect(screen.getByRole('link', { name: '+20 102 053 7091' })).toHaveAttribute('href', 'tel:201020537091')
    expect(screen.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', 'https://wa.me/201020537091')
  })

  it('shows a dash and no links when there is no number', () => {
    const { container } = render(<ContactPhone phone={null} />)
    expect(container).toHaveTextContent('-')
    expect(screen.queryByRole('link')).toBeNull()
  })
})
