import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DeleteAccountDialog, deleteConfirmationMatches } from '@/components/ui/DeleteAccountDialog'

describe('deleteConfirmationMatches', () => {
  it('requires the exact email, ignoring case and surrounding spaces', () => {
    expect(deleteConfirmationMatches('Student@Example.com', ' student@example.com ')).toBe(true)
    expect(deleteConfirmationMatches('student@example.com', 'student@example')).toBe(false)
    expect(deleteConfirmationMatches('student@example.com', '')).toBe(false)
  })
})

describe('DeleteAccountDialog', () => {
  it('keeps Delete disabled until the account email is typed', () => {
    const onConfirm = vi.fn()
    render(<DeleteAccountDialog email="student@example.com" onConfirm={onConfirm} onCancel={() => {}} />)
    const confirm = screen.getByRole('button', { name: 'Delete account' })
    expect(confirm).toBeDisabled()

    fireEvent.change(screen.getByLabelText('Type the account email to confirm deletion'), { target: { value: 'someone-else@example.com' } })
    expect(confirm).toBeDisabled()

    fireEvent.change(screen.getByLabelText('Type the account email to confirm deletion'), { target: { value: 'student@example.com' } })
    expect(confirm).toBeEnabled()
    fireEvent.click(confirm)
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('renders nothing when there is no account to delete', () => {
    render(<DeleteAccountDialog email={null} onConfirm={() => {}} onCancel={() => {}} />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
