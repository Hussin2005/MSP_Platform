import { useEffect, useState, type FormEvent } from 'react'
import { CameraIcon, CheckIcon, QrCodeIcon } from '@/components/icons'
import { Badge, Button, Card, CardBody, CardHeader, Input } from '@/components/ui'
import { useToast } from '@/features/toast/ToastProvider'
import { CHECKIN_CODE_LENGTH, CHECKIN_CODE_PATTERN, checkInWithCode, normaliseCheckinCode, type CheckinResult } from '@/services/checkin'
import { formatDateTime } from '@/utils/format'
import { QrScanner } from './QrScanner'

const STATUS_TEXT: Record<string, string> = { present: 'present', late: 'late', absent: 'absent', excused: 'excused' }

/**
 * The student's side of attendance check-in: type the code the instructor shows, or scan its QR. The record is
 * written by the database, which decides present or late and never overwrites a mark the instructor set.
 */
export function StudentCheckinCard({ initialCode = '', onCheckedIn }: { initialCode?: string; onCheckedIn?: () => void }) {
  const { toast } = useToast()
  const [code, setCode] = useState(() => normaliseCheckinCode(initialCode))
  const [busy, setBusy] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [result, setResult] = useState<CheckinResult | null>(null)

  useEffect(() => {
    setCode(normaliseCheckinCode(initialCode))
  }, [initialCode])

  async function submit(event?: FormEvent) {
    event?.preventDefault()
    if (!CHECKIN_CODE_PATTERN.test(code)) {
      toast({ title: `Type the ${CHECKIN_CODE_LENGTH}-character code`, description: 'It is on the screen your instructor is showing.', tone: 'error' })
      return
    }
    setBusy(true)
    try {
      const record = await checkInWithCode(code)
      setResult(record)
      onCheckedIn?.()
      toast({
        title: record.already ? 'Your attendance was already recorded' : `You are marked ${STATUS_TEXT[record.status] ?? record.status}`,
        description: `Session ${record.sessionNumber}: ${record.sessionTitle}`,
        tone: record.already && record.status === 'absent' ? 'warning' : 'success',
      })
    } catch (e) {
      setResult(null)
      toast({ title: 'Check-in failed', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  function onScan(scanned: string) {
    setScanning(false)
    setCode(scanned)
    void checkInWithCode(scanned)
      .then((record) => {
        setResult(record)
        onCheckedIn?.()
        toast({
          title: record.already ? 'Your attendance was already recorded' : `You are marked ${STATUS_TEXT[record.status] ?? record.status}`,
          description: `Session ${record.sessionNumber}: ${record.sessionTitle}`,
          tone: 'success',
        })
      })
      .catch((e: unknown) => toast({ title: 'Check-in failed', description: e instanceof Error ? e.message : undefined, tone: 'error' }))
  }

  return (
    <Card>
      <CardHeader title="Check in" description="Type the code your instructor shows, or scan its QR code." />
      <CardBody className="space-y-3">
        <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => void submit(e)}>
          <Input
            aria-label="Check-in code"
            className="font-mono text-lg uppercase tracking-[0.3em] sm:max-w-56"
            value={code}
            inputMode="text"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            maxLength={CHECKIN_CODE_LENGTH}
            placeholder="ABC123"
            onChange={(e) => setCode(normaliseCheckinCode(e.target.value))}
          />
          <div className="flex gap-2">
            <Button type="submit" loading={busy} data-testid="check-in">Check in</Button>
            <Button type="button" variant="secondary" leadingIcon={<CameraIcon width={16} height={16} />} onClick={() => setScanning(true)}>
              Scan QR
            </Button>
          </div>
        </form>

        {result && (
          <div role="status" className="rounded-md bg-success-soft px-3 py-2.5 text-sm text-success">
            <p className="flex items-center gap-2 font-medium">
              <CheckIcon width={16} height={16} />
              {result.already ? 'Already recorded as' : 'You are marked'} {STATUS_TEXT[result.status] ?? result.status}
              {result.status === 'present' || result.status === 'late' ? <Badge tone={result.status === 'late' ? 'warning' : 'success'}>{STATUS_TEXT[result.status]}</Badge> : null}
            </p>
            <p className="mt-1">
              Session {result.sessionNumber}: {result.sessionTitle} · {result.trackTitle} · {formatDateTime(result.startsAt)}
            </p>
            {result.already && <p className="mt-1 text-xs">This session already had a record for you, so nothing was changed. Ask your instructor if it looks wrong.</p>}
          </div>
        )}

        <p className="flex items-start gap-1.5 text-xs text-fg-muted">
          <QrCodeIcon width={14} height={14} className="mt-0.5 shrink-0" />
          A code works only while your instructor has it open, and only for the session it was opened for.
        </p>
      </CardBody>
      <QrScanner open={scanning} onClose={() => setScanning(false)} onCode={onScan} />
    </Card>
  )
}
