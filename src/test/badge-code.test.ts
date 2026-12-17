import { beforeEach, describe, expect, it, vi } from 'vitest'

/** The database stand-in: `rpc` records the save_badge call, `codes` answers the badges table read. */
const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  codes: vi.fn(),
}))

vi.mock('@/services/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/db')>()
  return {
    ...actual,
    db: () => ({
      rpc: mocks.rpc,
      from: (table: string) => ({
        select: () => (table === 'badges' ? mocks.codes() : Promise.resolve({ data: [], error: null })),
      }),
    }),
  }
})

const { badgeCodeFromName, saveBadge, uniqueBadgeCode } = await import('@/services/gamification')

const badge = (over: Record<string, unknown> = {}) => ({
  id: null as string | null,
  name: 'Star Performer',
  description: '',
  icon: '🏅',
  criteria: '',
  trackId: null,
  isActive: true,
  isRepeatable: false,
  ...over,
})

const codesInUse = (...codes: string[]) => mocks.codes.mockResolvedValue({ data: codes.map((code) => ({ code })), error: null })

describe('badgeCodeFromName', () => {
  it('turns the name into a lowercase underscore code', () => {
    expect(badgeCodeFromName('Star Performer')).toBe('star_performer')
    expect(badgeCodeFromName('Team Player')).toBe('team_player')
  })

  it('drops punctuation and collapses runs of other characters', () => {
    expect(badgeCodeFromName('  Top 10 -- Winner! ')).toBe('top_10_winner')
  })

  it('removes accents', () => {
    expect(badgeCodeFromName('Café Champion')).toBe('cafe_champion')
  })

  it('generates a code when the name has no Latin letters or digits', () => {
    expect(badgeCodeFromName('نجم الشهر')).toMatch(/^badge_[0-9a-z]{6}$/)
    expect(badgeCodeFromName('🎓')).toMatch(/^badge_[0-9a-z]{6}$/)
    expect(badgeCodeFromName('a')).toMatch(/^badge_[0-9a-z]{6}$/)
  })

  it('gives different names different generated codes', () => {
    expect(badgeCodeFromName('نجم الشهر')).not.toBe(badgeCodeFromName('بطل الأسبوع'))
  })

  it('always fits the database rule', () => {
    const long = badgeCodeFromName('A'.repeat(200))
    expect(long).toHaveLength(60)
    for (const name of ['Star Performer', 'نجم', 'a', '...', '   ', 'x'.repeat(300)]) {
      expect(badgeCodeFromName(name)).toMatch(/^[a-z0-9_]{2,60}$/)
    }
  })
})

describe('uniqueBadgeCode', () => {
  it('keeps the code when nothing uses it', () => {
    expect(uniqueBadgeCode('star_performer', ['team_player'])).toBe('star_performer')
  })

  it('adds a number when the code is taken', () => {
    expect(uniqueBadgeCode('star', ['star'])).toBe('star_2')
    expect(uniqueBadgeCode('star', ['star', 'star_2'])).toBe('star_3')
  })

  it('ignores case when checking what is taken', () => {
    expect(uniqueBadgeCode('star', ['STAR'])).toBe('star_2')
  })

  it('stays inside the length limit when adding a number', () => {
    const base = 'a'.repeat(60)
    const code = uniqueBadgeCode(base, [base])
    expect(code).toHaveLength(60)
    expect(code).toMatch(/^[a-z0-9_]{2,60}$/)
  })
})

describe('saveBadge', () => {
  beforeEach(() => {
    mocks.rpc.mockReset()
    mocks.codes.mockReset()
  })

  it('creates a badge with a code generated from its name', async () => {
    codesInUse('team_player')
    mocks.rpc.mockResolvedValue({ data: 'b1', error: null })
    await expect(saveBadge(badge())).resolves.toBe('b1')
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
    expect(mocks.rpc).toHaveBeenCalledWith('save_badge', expect.objectContaining({ _id: null, _code: 'star_performer', _name: 'Star Performer' }))
  })

  it('numbers the code when a badge already uses it', async () => {
    codesInUse('star_performer')
    mocks.rpc.mockResolvedValue({ data: 'b2', error: null })
    await saveBadge(badge())
    expect(mocks.rpc).toHaveBeenCalledWith('save_badge', expect.objectContaining({ _code: 'star_performer_2' }))
  })

  it('generates a working code for a name with no Latin letters', async () => {
    codesInUse()
    mocks.rpc.mockResolvedValue({ data: 'b3', error: null })
    await saveBadge(badge({ name: 'نجم الشهر' }))
    expect(mocks.rpc).toHaveBeenCalledWith('save_badge', expect.objectContaining({ _code: expect.stringMatching(/^badge_[0-9a-z]{6}$/) }))
  })

  it('takes the next free code when another badge claims it first', async () => {
    mocks.codes
      .mockResolvedValueOnce({ data: [], error: null })
      .mockResolvedValue({ data: [{ code: 'star_performer' }], error: null })
    mocks.rpc
      .mockResolvedValueOnce({ data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "badges_code_key"' } })
      .mockResolvedValueOnce({ data: 'b4', error: null })
    await expect(saveBadge(badge())).resolves.toBe('b4')
    expect(mocks.rpc).toHaveBeenNthCalledWith(1, 'save_badge', expect.objectContaining({ _code: 'star_performer' }))
    expect(mocks.rpc).toHaveBeenNthCalledWith(2, 'save_badge', expect.objectContaining({ _code: 'star_performer_2' }))
  })

  it('keeps the code of a badge being edited, even when its name changes', async () => {
    mocks.rpc.mockResolvedValue({ data: 'b1', error: null })
    await saveBadge(badge({ id: 'b1', code: 'star', name: 'Star Performer Award' }))
    expect(mocks.codes).not.toHaveBeenCalled()
    expect(mocks.rpc).toHaveBeenCalledWith('save_badge', expect.objectContaining({ _id: 'b1', _code: 'star', _name: 'Star Performer Award' }))
  })

  it('reports any other database error instead of retrying', async () => {
    codesInUse()
    mocks.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'not allowed' } })
    await expect(saveBadge(badge())).rejects.toThrow('You do not have permission to do that.')
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
  })
})
