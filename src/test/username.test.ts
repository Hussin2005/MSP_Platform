import { describe, expect, it } from 'vitest'
import { parseContext } from '@/features/auth/AuthProvider'
import { username } from '@/utils/validators'

describe('username rules', () => {
  const rule = username()
  it('accepts lowercase letters, digits, dots and underscores, ignoring case and outer spaces', () => {
    expect(rule('ali_hassan.7')).toBeUndefined()
    expect(rule('  Ali_Hassan  ')).toBeUndefined()
  })
  it('rejects too short, too long and other characters', () => {
    expect(rule('ab')).toBeDefined()
    expect(rule('a'.repeat(31))).toBeDefined()
    expect(rule('has space')).toBeDefined()
    expect(rule('نبيل123')).toBeDefined()
    expect(rule('a@b.com')).toBeDefined()
  })
})

describe('session context username', () => {
  const base = { user_id: 'u1', full_name: 'Real Name', is_active: true, profile_completed: true, roles: ['student'], role: 'student' }
  it('shows the username once it is set', () => {
    const c = parseContext({ ...base, username: 'cool_one' })!
    expect(c.username).toBe('cool_one')
    expect(c.displayName).toBe('cool_one')
  })
  it('has no username for accounts from before usernames existed, and falls back to the full name for display', () => {
    const c = parseContext({ ...base, username: null })!
    expect(c.username).toBeNull()
    expect(c.displayName).toBe('Real Name')
  })
})
