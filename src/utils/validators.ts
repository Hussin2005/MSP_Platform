/** Small composable validators for forms. Each returns an error message or undefined. */
export type Validator<T = string> = (value: T) => string | undefined

export const required =
  (message = 'This field is required'): Validator =>
  (v) => (v.trim().length === 0 ? message : undefined)

export const minLength =
  (n: number, message?: string): Validator =>
  (v) => (v.length < n ? (message ?? `Must be at least ${n} characters`) : undefined)

export const maxLength =
  (n: number, message?: string): Validator =>
  (v) => (v.length > n ? (message ?? `Must be at most ${n} characters`) : undefined)

export const email =
  (message = 'Enter a valid email address'): Validator =>
  (v) => (v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? undefined : message)

export function validate<T>(value: T, validators: Validator<T>[]): string | undefined {
  for (const fn of validators) {
    const err = fn(value)
    if (err) return err
  }
  return undefined
}

/** At least 8 characters with a letter and a number. */
export const strongPassword =
  (message = 'Use at least 8 characters with a letter and a number'): Validator =>
  (v) => (v.length >= 8 && /[A-Za-z]/.test(v) && /\d/.test(v) ? undefined : message)

export const matches =
  (other: string, message = 'Passwords do not match'): Validator =>
  (v) => (v === other ? undefined : message)

/** Lowercase letters, digits, "." and "_", 3 to 30 characters. Case is ignored (stored lowercase). */
export const username =
  (message = 'Use 3 to 30 letters, numbers, dots or underscores'): Validator =>
  (v) => (/^[a-z0-9._]{3,30}$/.test(v.trim().toLowerCase()) ? undefined : message)

export const phone =
  (message = 'Enter a valid phone number, e.g. +20 100 000 0000'): Validator =>
  (v) => (v === '' || /^[+0-9 ()-]{7,20}$/.test(v) ? undefined : message)
