import { useId, useState } from 'react'

/** A titled section the admin can fold away. Open by default so the numbers are visible on arrival. */
export function CollapsibleSection({ title, description, children, defaultOpen = true, testId }: { title: string; description?: string; children: React.ReactNode; defaultOpen?: boolean; testId?: string }) {
  const [open, setOpen] = useState(defaultOpen)
  const id = useId()
  return (
    <section className="mb-6 rounded-lg border border-border bg-surface" data-testid={testId}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-start">
        <span>
          <span className="block text-sm font-semibold text-fg">{title}</span>
          {description && <span className="mt-0.5 block text-xs text-fg-muted">{description}</span>}
        </span>
        <span aria-hidden="true" className="text-xs text-fg-muted">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && <div id={id} className="border-t border-border p-4">{children}</div>}
    </section>
  )
}
