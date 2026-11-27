import { describe, expect, it } from 'vitest'
import { attachmentPath, canSubmitNow, extensionOf, isHttpsLink, pointsForScore, studentState, submissionPath, validateAssignmentFile } from '@/utils/assignments'

const base = { status: 'published' as const, startsAt: null, dueAt: null, allowLate: false, allowResubmission: true }
const past = new Date(Date.now() - 86400000).toISOString()
const future = new Date(Date.now() + 86400000).toISOString()

describe('assignment file rules', () => {
  it('reads extensions', () => { expect(extensionOf('A.B.PDF')).toBe('pdf') })
  it('accepts allowed types and rejects others', () => {
    expect(validateAssignmentFile({ name: 'a.pdf', size: 10 }).ok).toBe(true)
    expect(validateAssignmentFile({ name: 'a.exe', size: 10 }).ok).toBe(false)
    expect(validateAssignmentFile({ name: 'a.zip', size: 10 }, ['pdf']).ok).toBe(false)
  })
  it('rejects empty and oversized files', () => {
    expect(validateAssignmentFile({ name: 'a.pdf', size: 0 }).ok).toBe(false)
    expect(validateAssignmentFile({ name: 'a.pdf', size: 26 * 1024 * 1024 }).ok).toBe(false)
  })
})
describe('links and paths', () => {
  it('requires https', () => { expect(isHttpsLink('https://x.dev/a')).toBe(true); expect(isHttpsLink('http://x.dev')).toBe(false); expect(isHttpsLink('javascript:alert(1)')).toBe(false) })
  it('builds scoped paths', () => {
    expect(attachmentPath('t', 'a', 'f.pdf', 'u')).toMatch(/^t\/a\/instructions\//)
    expect(submissionPath('t', 'a', 's', 'f.pdf', 'u')).toMatch(/^t\/a\/submissions\/s\//)
  })
})
describe('student state', () => {
  it('derives states', () => {
    expect(studentState(base, null)).toBe('open')
    expect(studentState({ ...base, startsAt: future }, null)).toBe('upcoming')
    expect(studentState({ ...base, dueAt: past }, null)).toBe('closed')
    expect(studentState({ ...base, dueAt: past, allowLate: true }, null)).toBe('overdue')
    expect(studentState(base, { evaluated: false })).toBe('submitted')
    expect(studentState(base, { evaluated: true })).toBe('evaluated')
  })
  it('blocks submission when it should', () => {
    expect(canSubmitNow(base, null).ok).toBe(true)
    expect(canSubmitNow({ ...base, status: 'closed' }, null).ok).toBe(false)
    expect(canSubmitNow({ ...base, dueAt: past }, null).ok).toBe(false)
    expect(canSubmitNow(base, { evaluated: true }).ok).toBe(false)
    expect(canSubmitNow({ ...base, allowResubmission: false }, { evaluated: false }).ok).toBe(false)
  })
})
describe('points', () => {
  it('is proportional and rounded', () => {
    expect(pointsForScore(50, 100, 20)).toBe(10)
    expect(pointsForScore(7, 10, 5)).toBe(4)
    expect(pointsForScore(5, 10, 0)).toBe(0)
  })
})
