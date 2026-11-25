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
