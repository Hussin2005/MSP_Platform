import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { AlertIcon, CheckIcon, CloseIcon, InfoIcon, XCircleIcon } from '@/components/icons'

export type ToastTone = 'success' | 'error' | 'info' | 'warning'
export interface ToastInput {
  title: string
  description?: string
  tone?: ToastTone
  /** ms; 0 keeps it until dismissed. Default 5000. */
  duration?: number
}
interface ToastItem extends ToastInput {
  id: number
}
interface ToastApi {
  toast: (t: ToastInput) => number
  dismiss: (id: number) => void
}

const ToastContext = createContext<ToastApi | null>(null)

const toneStyle: Record<ToastTone, { icon: ReactNode; bar: string }> = {
  success: { icon: <CheckIcon width={18} height={18} />, bar: 'text-success' },
  error: { icon: <XCircleIcon width={18} height={18} />, bar: 'text-danger' },
  info: { icon: <InfoIcon width={18} height={18} />, bar: 'text-info' },
  warning: { icon: <AlertIcon width={18} height={18} />, bar: 'text-warning' },
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const nextId = useRef(1)

  const dismiss = useCallback((id: number) => setItems((prev) => prev.filter((t) => t.id !== id)), [])
  const toast = useCallback(
    (t: ToastInput) => {
      const id = nextId.current++
      setItems((prev) => [...prev.slice(-3), { ...t, id }])
      const duration = t.duration ?? 5000
      if (duration > 0) window.setTimeout(() => dismiss(id), duration)
      return id
    },
    [dismiss],
  )
  const api = useMemo(() => ({ toast, dismiss }), [toast, dismiss])

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-4 sm:items-end" aria-live="polite" aria-atomic="false">
        {items.map((t) => {
          const tone = t.tone ?? 'info'
          return (
            <div
              key={t.id}
              role={tone === 'error' ? 'alert' : 'status'}
              className="pointer-events-auto flex w-full max-w-sm animate-slide-in items-start gap-3 rounded-lg bg-surface p-3.5 shadow-pop"
            >
              <span className={cn('mt-0.5', toneStyle[tone].bar)}>{toneStyle[tone].icon}</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-fg">{t.title}</p>
                {t.description && <p className="mt-0.5 text-sm text-fg-muted">{t.description}</p>}
              </div>
              <button type="button" aria-label="Dismiss notification" onClick={() => dismiss(t.id)} className="rounded p-1 text-fg-subtle hover:bg-surface-2 hover:text-fg">
                <CloseIcon width={16} height={16} />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>')
  return ctx
}
