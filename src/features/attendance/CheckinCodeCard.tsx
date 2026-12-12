import { useEffect, useMemo, useState } from 'react'
import { QrCodeIcon } from '@/components/icons'
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, Skeleton } from '@/components/ui'
import { useToast } from '@/features/toast/ToastProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { checkinUrl, closeCheckinCode, currentCheckinCode, openCheckinCode } from '@/services/checkin'
import { formatDateTime } from '@/utils/format'
import { QrCode } from './QrCode'

/** How long a fresh code lives, in minutes. The database enforces the same default. */
export const CODE_MINUTES = 30
/** A check-in is late after this long past the session start. The database applies the same rule. */
export const LATE_AFTER_MINUTES = 15
const OPENS_BEFORE_MS = 60 * 60 * 1000
const CLOSES_AFTER_MS = 12 * 60 * 60 * 1000

function remaining(expiresAt: string, now: number): string {
  const ms = new Date(expiresAt).getTime() - now
  if (ms <= 0) return 'expired'
  const minutes = Math.floor(ms / 60000)
  const seconds = Math.floor((ms % 60000) / 1000)
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

/**
 * The check-in code of one session, for the instructor: open it, show the code and its QR, close it.
 * The student's side of this is the check-in card on My attendance.
 */
export function CheckinCodeCard({ sessionId, sessionStartsAt, onChanged, onLiveChange }: { sessionId: string; sessionStartsAt: string | null; onChanged?: () => void; onLiveChange?: (live: boolean) => void }) {
  const { toast } = useToast()
  const code = useAsyncData(() => currentCheckinCode(sessionId), [sessionId])
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])

  const live = code.data ?? null

  // The parent keeps the roster refreshing only while a code is open.
  useEffect(() => {
    onLiveChange?.(Boolean(live))
  }, [live, onLiveChange])

  // When the code runs out, the card has to stop showing it as live.
  useEffect(() => {
    if (!live) return
    if (new Date(live.expiresAt).getTime() > now) return
    void code.reload()
  }, [live, now, code])

  const timing = useMemo(() => {
    if (!sessionStartsAt) return { open: true, note: '' }
    const start = new Date(sessionStartsAt).getTime()
    const opensAt = start - OPENS_BEFORE_MS
    const closesAt = start + CLOSES_AFTER_MS
    if (now < opensAt) return { open: false, note: `Check-in opens ${formatDateTime(new Date(opensAt))}, one hour before the session starts.` }
    if (now > closesAt) return { open: false, note: `Check-in closed ${formatDateTime(new Date(closesAt))}, twelve hours after the session started. Mark these students by hand below.` }
    return { open: true, note: '' }
  }, [sessionStartsAt, now])

  async function open() {
    setBusy(true)
    try {
      await openCheckinCode(sessionId, CODE_MINUTES)
      await code.reload()
      toast({ title: 'Check-in code opened', description: `Students can check in for ${CODE_MINUTES} minutes.`, tone: 'success' })
      onChanged?.()
    } catch (e) {
      toast({ title: 'Could not open a code', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  async function close() {
    setBusy(true)
    try {
      await closeCheckinCode(sessionId)
      await code.reload()
      toast({ title: 'Check-in closed', description: 'The code no longer works.', tone: 'success' })
      onChanged?.()
    } catch (e) {
      toast({ title: 'Could not close the code', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  if (code.loading && !code.data) return <Skeleton className="h-40 w-full" />
  if (code.error) return <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{code.error}</p>

  return (
    <Card>
      <CardHeader
        title="Check-in code"
        description={`Students open My attendance, then type this code or scan the QR. It works for ${CODE_MINUTES} minutes.`}
        action={live ? <Badge tone="success">Open</Badge> : undefined}
      />
      <CardBody>
        {live ? (
          <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
            <div className="shrink-0">
              <QrCode value={checkinUrl(live.code, window.location.origin)} />
            </div>
            <div className="min-w-0 flex-1 space-y-3 text-center sm:text-start">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-fg-muted">Code</p>
                <p data-testid="checkin-code" className="font-mono text-3xl font-semibold tracking-[0.3em] text-fg">{live.code}</p>
              </div>
              <p className="text-sm text-fg-muted">
                Expires in <span className="font-medium text-fg">{remaining(live.expiresAt, now)}</span> · closes {formatDateTime(live.expiresAt)}
              </p>
              <p className="break-all text-xs text-fg-subtle">{checkinUrl(live.code, window.location.origin)}</p>
              <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
                <Button size="sm" variant="secondary" onClick={() => void open()} loading={busy}>New code</Button>
                <Button size="sm" variant="danger" onClick={() => void close()} loading={busy}>Close code</Button>
              </div>
            </div>
          </div>
        ) : (
          <EmptyState
            icon={<QrCodeIcon width={24} height={24} />}
            title="No open code"
            description={timing.open ? 'Open a code when the session starts. Students who check in are marked present, or late after 15 minutes.' : timing.note}
            action={timing.open ? <Button onClick={() => void open()} loading={busy}>Open check-in code</Button> : undefined}
          />
        )}
      </CardBody>
    </Card>
  )
}
