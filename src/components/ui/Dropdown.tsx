import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { useOnClickOutside } from '@/hooks/useOnClickOutside'

export interface DropdownItem {
  id: string
  label: string
  icon?: ReactNode
  onSelect?: () => void
  destructive?: boolean
  disabled?: boolean
  /** Renders a separator above this item. */
  separatorBefore?: boolean
}

export interface DropdownProps {
  /** Render the trigger. Spread `triggerProps` onto a button. */
  trigger: (props: { 'aria-haspopup': 'menu'; 'aria-expanded': boolean; 'aria-controls': string; onClick: () => void; ref: (el: HTMLButtonElement | null) => void }, open: boolean) => ReactNode
  items: DropdownItem[]
  header?: ReactNode
  align?: 'start' | 'end'
  className?: string
}

/** Menu button: Arrow keys, Home/End, Escape, type-away close, focus returns to the trigger. */
export function Dropdown({ trigger, items, header, align = 'end', className }: DropdownProps) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const triggerEl = useRef<HTMLButtonElement | null>(null)
  const itemEls = useRef<(HTMLButtonElement | null)[]>([])

  const close = useCallback((refocus = true) => {
    setOpen(false)
    if (refocus) triggerEl.current?.focus()
  }, [])
  useOnClickOutside(root, () => close(false), open)

  useEffect(() => {
    if (open) itemEls.current.find((el) => el && !el.disabled)?.focus()
  }, [open])

  const enabledEls = () => itemEls.current.filter((el): el is HTMLButtonElement => !!el && !el.disabled)
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return
    const els = enabledEls()
    const idx = els.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'ArrowDown') (e.preventDefault(), els[(idx + 1) % els.length]?.focus())
    else if (e.key === 'ArrowUp') (e.preventDefault(), els[(idx - 1 + els.length) % els.length]?.focus())
    else if (e.key === 'Home') (e.preventDefault(), els[0]?.focus())
    else if (e.key === 'End') (e.preventDefault(), els[els.length - 1]?.focus())
    else if (e.key === 'Escape') (e.preventDefault(), close())
    else if (e.key === 'Tab') close(false)
  }

  return (
    <div ref={root} className={cn('relative inline-block', className)} onKeyDown={onKeyDown}>
      {trigger(
        {
          'aria-haspopup': 'menu',
          'aria-expanded': open,
          'aria-controls': `${id}-menu`,
          onClick: () => setOpen((v) => !v),
          ref: (el) => {
            triggerEl.current = el
          },
        },
        open,
      )}
      {open && (
        <div
          id={`${id}-menu`}
          role="menu"
          className={cn('absolute z-40 mt-2 min-w-56 animate-pop-in rounded-lg bg-surface py-1 shadow-pop', align === 'end' ? 'end-0' : 'start-0')}
        >
          {header && <div className="border-b border-border px-3 py-2.5">{header}</div>}
          {items.map((item, i) => (
            <div key={item.id} role="none" className={cn(item.separatorBefore && 'mt-1 border-t border-border pt-1')}>
              <button
                ref={(el) => {
                  itemEls.current[i] = el
                }}
                role="menuitem"
                type="button"
                disabled={item.disabled}
                tabIndex={-1}
                onClick={() => {
                  item.onSelect?.()
                  close()
                }}
                className={cn(
                  'flex w-full items-center gap-2.5 px-3 py-2 text-start text-sm transition-colors focus-visible:ring-inset focus-visible:ring-offset-0 disabled:opacity-50',
                  item.destructive ? 'text-danger hover:bg-danger-soft' : 'text-fg hover:bg-surface-2',
                )}
              >
                {item.icon && <span className="text-fg-muted">{item.icon}</span>}
                {item.label}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
