import { useEffect, useRef, useState } from 'react'
import jsQR from 'jsqr'
import { Dialog } from '@/components/ui'
import { codeFromScan } from '@/services/checkin'

/**
 * Camera scanner for the check-in QR. The student points the phone at the code the instructor shows; the first
 * frame that holds a check-in code closes the dialog and hands the code back. Typing the code stays the
 * fallback, so a browser without camera access is never stuck.
 */
export function QrScanner({ open, onClose, onCode }: { open: boolean; onClose: () => void; onCode: (code: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    let frame = 0
    let stream: MediaStream | null = null
    setError(null)

    const scan = () => {
      if (cancelled) return
      const video = videoRef.current
      if (video && video.readyState >= 2 && video.videoWidth > 0) {
        // Downscale before decoding: a phone camera frame is far bigger than a QR needs, and this runs per frame.
        const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight))
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(video.videoWidth * scale)
        canvas.height = Math.round(video.videoHeight * scale)
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
          const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
          const found = jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' })
          if (found?.data) {
            const code = codeFromScan(found.data)
            if (code) {
              onCode(code)
              return
            }
          }
        }
      }
      frame = window.setTimeout(scan, 200)
    }

    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('This browser cannot open the camera. Type the code instead.')
        }
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
        if (cancelled) return
        const video = videoRef.current
        if (video) {
          video.srcObject = stream
          await video.play().catch(() => undefined)
        }
        scan()
      } catch (e) {
        if (cancelled) return
        const name = e instanceof DOMException ? e.name : ''
        setError(
          name === 'NotAllowedError'
            ? 'The camera is blocked. Allow camera access for this site, or type the code instead.'
            : e instanceof Error && e.message
              ? e.message
              : 'The camera could not be opened. Type the code instead.',
        )
      }
    }
    void start()

    return () => {
      cancelled = true
      window.clearTimeout(frame)
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [open, onCode])

  return (
    <Dialog open={open} onClose={onClose} title="Scan the check-in code" description="Point the camera at the QR code your instructor is showing." size="sm">
      <div className="space-y-3">
        <div className="overflow-hidden rounded-md bg-black">
          <video ref={videoRef} className="h-64 w-full object-cover" playsInline muted autoPlay aria-label="Camera preview" />
        </div>
        {error ? (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>
        ) : (
          <p className="text-sm text-fg-muted">Looking for a code…</p>
        )}
      </div>
    </Dialog>
  )
}
