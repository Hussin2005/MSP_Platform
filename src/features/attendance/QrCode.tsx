import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

/**
 * A QR code drawn as inline SVG. The modules stay dark on white whatever the theme, because a camera needs that
 * contrast to read it.
 */
export function QrCode({ value, size = 200 }: { value: string; size?: number }) {
  const [svg, setSvg] = useState('')

  useEffect(() => {
    let live = true
    QRCode.toString(value, { type: 'svg', margin: 1, width: size, errorCorrectionLevel: 'M', color: { dark: '#0b1220', light: '#ffffff' } })
      .then((markup) => {
        if (live) setSvg(markup)
      })
      .catch(() => {
        if (live) setSvg('')
      })
    return () => {
      live = false
    }
  }, [value, size])

  if (!svg) return <div className="rounded-md bg-white" style={{ width: size, height: size }} aria-hidden="true" />
  return (
    <div
      className="inline-block rounded-md bg-white p-2"
      style={{ width: size, height: size }}
      role="img"
      aria-label="QR code for the attendance check-in"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}
