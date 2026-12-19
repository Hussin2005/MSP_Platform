import { useCallback, useRef, useState } from 'react'

/**
 * State that outlives a page: a list filter, a search, a sort or an open tab is remembered in the
 * browser tab's sessionStorage, so it is still there after a refresh or after opening a record and
 * coming back. It is forgotten when the tab closes or when someone signs out, so a filter never
 * follows a different person into the platform.
 */
const PREFIX = 'msp.ui.'

function read<T>(key: string, fallback: T): T {
  try {
    const raw = window.sessionStorage.getItem(PREFIX + key)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

/** Forget every remembered filter, search, sort and tab. Used when someone signs out. */
export function clearPersistedState() {
  try {
    const keys: string[] = []
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const k = window.sessionStorage.key(i)
      if (k && k.startsWith(PREFIX)) keys.push(k)
    }
    for (const k of keys) window.sessionStorage.removeItem(k)
  } catch {
    /* storage unavailable (private mode, blocked cookies) - nothing to clear */
  }
}

export function usePersistedState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => read(key, initial))
  const current = useRef(value)
  current.current = value
  const set = useCallback(
    (next: T | ((prev: T) => T)) => {
      const resolved = typeof next === 'function' ? (next as (prev: T) => T)(current.current) : next
      current.current = resolved
      try {
        window.sessionStorage.setItem(PREFIX + key, JSON.stringify(resolved))
      } catch {
        /* ignore quota / privacy mode */
      }
      setValue(resolved)
    },
    [key],
  )
  return [value, set] as const
}
