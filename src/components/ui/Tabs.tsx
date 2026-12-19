import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from '@/lib/cn'

export interface TabItem {
  id: string
  label: string
  content: ReactNode
  disabled?: boolean
}

/**
 * Accessible tabs: roving tabindex, Arrow/Home/End keys, aria-selected / aria-controls.
 * Uncontrolled by default. Pass activeId with onChange to keep the open tab somewhere (a remembered tab).
 */
export function Tabs({ items, defaultId, activeId, onChange, className }: { items: TabItem[]; defaultId?: string; activeId?: string; onChange?: (id: string) => void; className?: string }) {
  const base = useId()
  const fallback = defaultId ?? items.find((i) => !i.disabled)?.id ?? items[0]?.id
  const [internal, setInternal] = useState(fallback)
  const wanted = activeId ?? internal
  // A remembered tab that is not on the page any more (no imported applicants, a category with no tracks) falls back.
  const active = items.some((i) => i.id === wanted && !i.disabled) ? wanted : fallback
  const select = (id: string) => {
    setInternal(id)
    onChange?.(id)
  }
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})
  const enabled = items.filter((i) => !i.disabled)

  const onKeyDown = (e: KeyboardEvent) => {
    const idx = enabled.findIndex((i) => i.id === active)
    const rtl = document.documentElement.dir === 'rtl'
    let next = idx
    if (e.key === (rtl ? 'ArrowLeft' : 'ArrowRight')) next = (idx + 1) % enabled.length
    else if (e.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) next = (idx - 1 + enabled.length) % enabled.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = enabled.length - 1
    else return
    e.preventDefault()
    const id = enabled[next].id
    select(id)
    refs.current[id]?.focus()
  }

  return (
    <div className={className}>
      <div role="tablist" onKeyDown={onKeyDown} className="flex gap-1 overflow-x-auto border-b border-border">
        {items.map((t) => {
          const selected = t.id === active
          return (
            <button
              key={t.id}
              ref={(el) => {
                refs.current[t.id] = el
              }}
              role="tab"
              id={`${base}-tab-${t.id}`}
              aria-selected={selected}
              aria-controls={`${base}-panel-${t.id}`}
              tabIndex={selected ? 0 : -1}
              disabled={t.disabled}
              onClick={() => select(t.id)}
              className={cn(
                '-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition-colors disabled:opacity-50',
                selected ? 'border-brand text-brand-soft-fg dark:text-brand' : 'border-transparent text-fg-muted hover:text-fg',
              )}
            >
              {t.label}
            </button>
          )
        })}
      </div>
      {items.map((t) => (
        <div key={t.id} role="tabpanel" id={`${base}-panel-${t.id}`} aria-labelledby={`${base}-tab-${t.id}`} hidden={t.id !== active} tabIndex={0} className="pt-4">
          {t.id === active && t.content}
        </div>
      ))}
    </div>
  )
}
