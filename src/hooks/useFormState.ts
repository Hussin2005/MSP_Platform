import { useCallback, useState, type ChangeEvent } from 'react'
import { validate, type Validator } from '@/utils/validators'

type Rules<T> = { [K in keyof T]?: Validator<T[K]>[] }

/**
 * Minimal reusable form state: values, touched, errors, per-field props and submit handling.
 * Validation runs on blur, on change after the first blur, and on submit.
 */
export function useFormState<T extends Record<string, string>>(initial: T, rulesInput: Rules<T> | ((values: T) => Rules<T>)) {
  const [values, setValues] = useState<T>(initial)
  const rules = typeof rulesInput === 'function' ? rulesInput(values) : rulesInput
  const [touched, setTouched] = useState<Partial<Record<keyof T, boolean>>>({})
  const [submitting, setSubmitting] = useState(false)

  const errorFor = useCallback(
    (name: keyof T, v: T = values) => validate(v[name], (rules[name] ?? []) as Validator<T[keyof T]>[]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(Object.keys(rules)), values, rules],
  )

  const errors = Object.keys(values).reduce(
    (acc, k) => {
      const key = k as keyof T
      acc[key] = touched[key] ? errorFor(key) : undefined
      return acc
    },
    {} as Partial<Record<keyof T, string | undefined>>,
  )

  const field = (name: keyof T) => ({
    name: String(name),
    value: values[name],
    error: errors[name],
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setValues((prev) => ({ ...prev, [name]: e.target.value })),
    onBlur: () => setTouched((prev) => ({ ...prev, [name]: true })),
  })

  const handleSubmit = (onValid: (values: T) => void | Promise<void>) => async (e: { preventDefault: () => void }) => {
    e.preventDefault()
    const allTouched = Object.keys(values).reduce((a, k) => ({ ...a, [k]: true }), {} as Partial<Record<keyof T, boolean>>)
    setTouched(allTouched)
    const hasError = (Object.keys(values) as (keyof T)[]).some((k) => errorFor(k) !== undefined)
    if (hasError) return
    setSubmitting(true)
    try {
      await onValid(values)
    } finally {
      setSubmitting(false)
    }
  }

  /** Set a value from a control that is not a single input, such as a checkbox list. */
  const setValue = (name: keyof T, value: string) => {
    setValues((prev) => ({ ...prev, [name]: value }))
    setTouched((prev) => ({ ...prev, [name]: true }))
  }

  const reset = () => {
    setValues(initial)
    setTouched({})
  }

  return { values, errors, field, setValue, handleSubmit, submitting, reset }
}
