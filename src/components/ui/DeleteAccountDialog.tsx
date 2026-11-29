import { useEffect, useState } from 'react'
import { Button } from './Button'
import { Dialog } from './Dialog'
import { FormField } from './FormField'
import { Input } from './Input'

export interface DeleteAccountDialogProps {
  /** The account being deleted, or null when the dialog is closed. */
  email: string | null
  loading?: boolean
  onConfirm: () => void
  onCancel: () => void
}

/** The typed email must match the account email (case/space-insensitive) before deletion can be confirmed. */
export function deleteConfirmationMatches(email: string, typed: string): boolean {
  return typed.trim().toLowerCase() === email.trim().toLowerCase()
}

/**
 * Final step of account deletion (platform owner only). The delete button stays disabled
 * until the owner types the account's email, so a deletion can never be one misclick.
 */
export function DeleteAccountDialog({ email, loading, onConfirm, onCancel }: DeleteAccountDialogProps) {
  const [typed, setTyped] = useState('')
  useEffect(() => {
    if (email !== null) setTyped('')
  }, [email])
  const open = email !== null
  const matches = email !== null && deleteConfirmationMatches(email, typed)
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title="Delete this account permanently?"
      description={email ? `${email} and everything attached to it (applications, enrollments, submissions, attendance, badges and points) will be deleted. This cannot be undone.` : ''}
      size="sm"
      dismissible={!loading}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} disabled={loading} data-autofocus>
            Cancel
          </Button>
          <Button variant="danger" onClick={onConfirm} loading={loading} disabled={!matches}>
            Delete account
          </Button>
        </>
      }
    >
      <FormField label={`Type ${email ?? ''} to confirm`}>
        <Input
          type="email"
          inputMode="email"
          autoComplete="off"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          aria-label="Type the account email to confirm deletion"
        />
      </FormField>
    </Dialog>
  )
}
