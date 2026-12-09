import { useState } from 'react'
import { Link } from 'react-router-dom'
import { PlusIcon } from '@/components/icons'
import { Badge, Button, Card, CardBody, CardHeader, Checkbox, DataTable, Dialog, FormField, Input, Select, Skeleton, Textarea, type Column } from '@/components/ui'
import { useToast } from '@/features/toast/ToastProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getTrackStudents } from '@/services/attendance'
import {
  awardPoints, getPlatformSetting, listPointRules, listPointTransactions, reversePointTransaction, savePointRule,
  setInstructorManualLimit, setPointRuleActive, type PointRule, type PointTransaction,
} from '@/services/gamification'
import { formatDateTime } from '@/utils/format'

const SOURCE_LABEL: Record<string, string> = {
  assignment: 'Assignment', assignment_adjustment: 'Grade change', attendance_record: 'Attendance',
  attendance_adjustment: 'Attendance change', manual: 'Manual', reversal: 'Reversal', workshop: 'Workshop', achievement: 'Achievement',
}

/** Awarding points, reading the ledger, and (for admins) the rules behind them. One track at a time. */
export function PointsManager({ trackId, isAdmin }: { trackId: string; isAdmin: boolean }) {
  const { toast } = useToast()
  const students = useAsyncData(() => getTrackStudents(trackId), [trackId])
  const rules = useAsyncData(listPointRules, [])
  const ledger = useAsyncData(() => listPointTransactions({ trackId, limit: 50 }), [trackId])
  const limit = useAsyncData(() => getPlatformSetting('instructor_manual_points_max'), [])
  const [awarding, setAwarding] = useState(false)
  const [reversing, setReversing] = useState<PointTransaction | null>(null)
  const [editingRule, setEditingRule] = useState<{ rule: PointRule | null } | null>(null)

  const trackRules = (rules.data ?? []).filter((r) => r.isActive && (r.trackId === null || r.trackId === trackId))
  const manualLimit = isAdmin ? Number.POSITIVE_INFINITY : (limit.data ?? 0)

  const columns: Column<PointTransaction>[] = [
    { key: 'when', header: 'When', sortValue: (r) => r.createdAt, sortFirst: 'desc',
      cell: (r) => <span className="whitespace-nowrap text-fg-muted">{formatDateTime(r.createdAt)}</span> },
    { key: 'student', header: 'Student', sortValue: (r) => r.studentName,
      cell: (r) => <Link className="font-medium text-brand hover:underline" to={`${isAdmin ? '/admin/users' : '/instructor/students'}/${r.studentId}`}>{r.studentName ?? 'Student'}</Link> },
    { key: 'points', header: 'Points', align: 'end', sortValue: (r) => r.points, sortFirst: 'desc', cell: (r) => <Badge tone={r.points > 0 ? 'success' : 'danger'}>{r.points > 0 ? `+${r.points}` : r.points}</Badge> },
    { key: 'source', header: 'Source', sortValue: (r) => SOURCE_LABEL[r.sourceType] ?? r.sourceType,
      cell: (r) => <span className="text-fg-muted">{SOURCE_LABEL[r.sourceType] ?? r.sourceType}{r.ruleName ? ` · ${r.ruleName}` : ''}</span> },
    { key: 'reason', header: 'Reason', sortValue: (r) => r.reason,
      cell: (r) => <span className="text-fg">{r.reason ?? '—'}</span> },
    { key: 'by', header: 'By', sortValue: (r) => r.awardedByName, cell: (r) => <span className="text-fg-muted">{r.awardedByName ?? 'System'}</span> },
  ]

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Award points" description={isAdmin ? 'Manual awards are unlimited for an admin.' : `Manual awards are limited to ${limit.data ?? 0} points; rule-based awards follow the rule value.`}
          action={<Button onClick={() => setAwarding(true)} disabled={(students.data ?? []).length === 0} data-testid="award-points"><PlusIcon width={16} height={16} /> Award points</Button>} />
        <CardBody>
          <p className="text-sm text-fg-muted">Every award is written to the append-only ledger with the student, the amount, the reason, the rule when one was used, and who issued it. The same source event can never be paid twice.</p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Recent awards in this track" description={`${ledger.data?.length ?? 0} entr${(ledger.data?.length ?? 0) === 1 ? 'y' : 'ies'} shown`} />
        <CardBody>
          {ledger.error && <p role="alert" className="mb-3 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{ledger.error}</p>}
          <DataTable columns={columns} rows={ledger.data ?? []} rowKey={(r) => r.id} caption="Point transactions" loading={ledger.loading && !ledger.data}
            emptyTitle="No points yet" emptyDescription="Awards made through assignments, attendance or a manual grant appear here." />
          {isAdmin && (ledger.data ?? []).length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {(ledger.data ?? []).filter((r) => !['assignment', 'assignment_adjustment', 'attendance_record', 'attendance_adjustment', 'reversal'].includes(r.sourceType)).slice(0, 3).map((r) => (
                <Button key={r.id} size="sm" variant="ghost" onClick={() => setReversing(r)}>Reverse {r.studentName ?? 'award'} ({r.points})</Button>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      {isAdmin && (
        <Card>
          <CardHeader title="Point rules" description="Rules give a fixed amount per event. A rule scoped to this track wins over the platform-wide rule with the same code."
            action={<Button variant="secondary" onClick={() => setEditingRule({ rule: null })} data-testid="new-rule"><PlusIcon width={16} height={16} /> New rule</Button>} />
          <CardBody className="space-y-4">
            {rules.error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{rules.error}</p>}
            {rules.loading && !rules.data ? <Skeleton className="h-24 w-full" /> : (
              <DataTable
                columns={[
                  { key: 'name', header: 'Rule', sortValue: (r: PointRule) => r.name,
                  cell: (r: PointRule) => <div><p className="font-medium text-fg">{r.name}</p><p className="text-xs text-fg-muted">{r.code}</p></div> },
                  { key: 'points', header: 'Points', align: 'end', sortValue: (r: PointRule) => r.points, sortFirst: 'desc', cell: (r: PointRule) => <Badge tone={r.points > 0 ? 'success' : 'danger'}>{r.points > 0 ? `+${r.points}` : r.points}</Badge> },
                  { key: 'scope', header: 'Scope', sortValue: (r: PointRule) => r.trackTitle ?? 'Platform-wide', cell: (r: PointRule) => <span className="text-fg-muted">{r.trackTitle ?? 'Platform-wide'}</span> },
                  { key: 'state', header: 'State', sortValue: (r: PointRule) => r.isActive, cell: (r: PointRule) => <Badge tone={r.isActive ? 'success' : 'neutral'}>{r.isActive ? 'Active' : 'Off'}</Badge> },
                  {
                    key: 'actions', header: '', align: 'end', cell: (r: PointRule) => (
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" onClick={() => setEditingRule({ rule: r })}>Edit</Button>
                        <Button size="sm" variant="ghost" onClick={() => void toggleRule(r)}>{r.isActive ? 'Turn off' : 'Turn on'}</Button>
                      </div>
                    ),
                  },
                ]}
                rows={rules.data ?? []} rowKey={(r) => r.id} caption="Point rules" emptyTitle="No rules yet" />
            )}
            <ManualLimitSetting current={limit.data ?? 0} onSaved={() => void limit.reload()} />
          </CardBody>
        </Card>
      )}

      {awarding && (
        <AwardDialog trackId={trackId} isAdmin={isAdmin} manualLimit={manualLimit} rules={trackRules}
          students={(students.data ?? []).map((s) => ({ id: s.studentId, name: s.fullName }))}
          onClose={() => setAwarding(false)}
          onDone={async () => { setAwarding(false); await Promise.all([ledger.reload(), students.reload()]) }} />
      )}
      {reversing && <ReverseDialog tx={reversing} onClose={() => setReversing(null)} onDone={async () => { setReversing(null); await Promise.all([ledger.reload(), students.reload()]) }} />}
      {editingRule && <RuleDialog rule={editingRule.rule} trackId={trackId} onClose={() => setEditingRule(null)} onDone={async () => { setEditingRule(null); await rules.reload() }} />}
    </div>
  )

  async function toggleRule(r: PointRule) {
    try {
      await setPointRuleActive(r.id, !r.isActive)
      toast({ title: r.isActive ? 'Rule turned off' : 'Rule turned on', tone: 'success' })
      await rules.reload()
    } catch (e) {
      toast({ title: 'Could not change the rule', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    }
  }
}

function AwardDialog({ trackId, isAdmin, manualLimit, rules, students, onClose, onDone }: {
  trackId: string; isAdmin: boolean; manualLimit: number; rules: PointRule[]
  students: { id: string; name: string }[]; onClose: () => void; onDone: () => Promise<void>
}) {
  const { toast } = useToast()
  const [studentId, setStudentId] = useState('')
  const [ruleId, setRuleId] = useState('')
  const [points, setPoints] = useState('5')
  const [reason, setReason] = useState('')
  const [platformWide, setPlatformWide] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const rule = rules.find((r) => r.id === ruleId) ?? null
  const manual = ruleId === ''

  async function submit() {
    if (!studentId) return setError('Choose a student.')
    if (!reason.trim()) return setError('Write the reason for the award.')
    const amount = manual ? Number(points) : rule?.points ?? 0
    if (manual && (!Number.isFinite(amount) || amount === 0)) return setError('Points must be a non-zero number.')
    if (manual && Math.abs(amount) > manualLimit) return setError(`A manual award is limited to ${manualLimit} points.`)
    setError(null)
    setBusy(true)
    try {
      await awardPoints({
        studentId, trackId: platformWide && isAdmin ? null : trackId, ruleId: manual ? null : ruleId,
        points: manual ? amount : null, sourceType: manual ? 'manual' : 'manual_rule', sourceId: manual ? null : crypto.randomUUID(), reason,
      })
      toast({ title: `Awarded ${amount} point(s)`, tone: 'success' })
      await onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not award the points')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={onClose} dismissible={!busy} title="Award points"
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={() => void submit()} loading={busy} data-testid="confirm-award">Award</Button></>}>
      <div className="space-y-4">
        {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        <FormField label="Student" required>
          <Select aria-label="Student" value={studentId} placeholder="Choose a student" options={students.map((s) => ({ value: s.id, label: s.name }))} onChange={(e) => setStudentId(e.target.value)} />
        </FormField>
        <FormField label="Rule">
          <Select aria-label="Rule" value={ruleId} options={[{ value: '', label: 'Manual points' }, ...rules.map((r) => ({ value: r.id, label: `${r.name} (${r.points})` }))]} onChange={(e) => setRuleId(e.target.value)} />
        </FormField>
        {manual && (
          <FormField label="Points" hint={`Between 1 and ${manualLimit === Number.POSITIVE_INFINITY ? 10000 : manualLimit}. Negative values deduct.`} required>
            <Input aria-label="Points" type="number" value={points} onChange={(e) => setPoints(e.target.value)} />
          </FormField>
        )}
        <FormField label="Reason" required hint="Shown to the student and kept in the ledger.">
          <Textarea aria-label="Reason" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </FormField>
        {isAdmin && <Checkbox label="Platform-wide (not counted in this track)" checked={platformWide} onChange={(e) => setPlatformWide(e.target.checked)} />}
      </div>
    </Dialog>
  )
}

function ReverseDialog({ tx, onClose, onDone }: { tx: PointTransaction; onClose: () => void; onDone: () => Promise<void> }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function submit() {
    if (!reason.trim()) return setError('Write why this award is reversed.')
    setBusy(true)
    try {
      await reversePointTransaction(tx.id, reason)
      await onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reverse the award')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open onClose={onClose} dismissible={!busy} title="Reverse an award"
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={() => void submit()} loading={busy}>Reverse</Button></>}>
      <div className="space-y-3">
        <p className="text-sm text-fg-muted">A compensating entry of {-tx.points} points is added. The original entry stays in the ledger.</p>
        {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        <FormField label="Reason" required><Input aria-label="Reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></FormField>
      </div>
    </Dialog>
  )
}

function RuleDialog({ rule, trackId, onClose, onDone }: { rule: PointRule | null; trackId: string; onClose: () => void; onDone: () => Promise<void> }) {
  const [code, setCode] = useState(rule?.code ?? '')
  const [name, setName] = useState(rule?.name ?? '')
  const [description, setDescription] = useState(rule?.description ?? '')
  const [points, setPoints] = useState(String(rule?.points ?? 5))
  const [scope, setScope] = useState(rule ? (rule.trackId ?? 'platform') : 'platform')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function save() {
    const amount = Number(points)
    if (!/^[a-z0-9_]{2,60}$/.test(code.trim().toLowerCase())) return setError('The code must be lowercase letters, digits or underscores.')
    if (!name.trim()) return setError('Give the rule a name.')
    if (!Number.isFinite(amount) || amount === 0) return setError('Points must be a non-zero number.')
    setBusy(true)
    try {
      await savePointRule({ id: rule?.id ?? null, code, name, description, points: amount, trackId: scope === 'platform' ? null : trackId, isActive: rule?.isActive ?? true })
      await onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the rule')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open onClose={onClose} dismissible={!busy} title={rule ? 'Edit rule' : 'New point rule'}
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={() => void save()} loading={busy}>{rule ? 'Save' : 'Create rule'}</Button></>}>
      <div className="space-y-4">
        {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Code" required hint="For example attendance_present."><Input aria-label="Code" value={code} onChange={(e) => setCode(e.target.value)} /></FormField>
          <FormField label="Name" required><Input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} /></FormField>
        </div>
        <FormField label="Description"><Textarea aria-label="Description" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Points" required><Input aria-label="Points" type="number" value={points} onChange={(e) => setPoints(e.target.value)} /></FormField>
          <FormField label="Scope">
            <Select aria-label="Scope" value={scope} options={[{ value: 'platform', label: 'Platform-wide' }, { value: 'track', label: 'This track only' }]} onChange={(e) => setScope(e.target.value)} />
          </FormField>
        </div>
      </div>
    </Dialog>
  )
}

function ManualLimitSetting({ current, onSaved }: { current: number; onSaved: () => void }) {
  const { toast } = useToast()
  const [value, setValue] = useState(String(current))
  const [busy, setBusy] = useState(false)
  async function save() {
    const amount = Number(value)
    if (!Number.isFinite(amount) || amount < 0 || amount > 10000) return toast({ title: 'Use a number between 0 and 10000', tone: 'error' })
    setBusy(true)
    try {
      await setInstructorManualLimit(amount)
      toast({ title: 'Instructor manual limit saved', tone: 'success' })
      onSaved()
    } catch (e) {
      toast({ title: 'Could not save the limit', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="rounded-md border border-border p-3">
      <p className="text-sm font-medium text-fg">Instructor manual award limit</p>
      <p className="mt-1 text-xs text-fg-muted">0 means instructors can only award through rules. Admins are never limited.</p>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <Input aria-label="Instructor manual limit" type="number" min={0} max={10000} className="w-32" value={value} onChange={(e) => setValue(e.target.value)} />
        <Button size="sm" variant="secondary" onClick={() => void save()} loading={busy}>Save limit</Button>
      </div>
    </div>
  )
}
