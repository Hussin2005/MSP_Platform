import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { routes } from '@/App'
import { Button, ConfirmDialog, DataTable, Dialog, Dropdown, FormField, Input, Pagination, Tabs } from '@/components/ui'
import { ThemeProvider, useTheme } from '@/features/theme/ThemeProvider'
import { ToastProvider, useToast } from '@/features/toast/ToastProvider'
import { email, minLength, required, validate } from '@/utils/validators'

function renderApp(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  return render(
    <ThemeProvider>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </ThemeProvider>,
  )
}

describe('routing', () => {
  it.each([
    ['/', 'Welcome to MSP Platform'],
    ['/tracks', 'Tracks'],
    ['/courses', 'Courses'],
    ['/assignments', 'Assignments'],
    ['/attendance', 'Attendance'],
    ['/leaderboard', 'Leaderboard'],
    ['/notifications', 'Notifications'],
    ['/settings', 'Settings'],
    ['/design-system', 'Design system'],
    ['/nope', 'Page not found'],
  ])('renders %s', (path, heading) => {
    renderApp(path)
    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument()
  })

  it('marks the current nav link and shows breadcrumbs', () => {
    renderApp('/courses')
    const main = screen.getAllByRole('navigation', { name: 'Main' })[0]
    expect(within(main).getByRole('link', { name: 'Courses' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent('Home')
  })
})

describe('Button', () => {
  it('fires onClick, and is inert while loading', async () => {
    const onClick = vi.fn()
    const { rerender } = render(<Button onClick={onClick}>Save</Button>)
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onClick).toHaveBeenCalledTimes(1)
    rerender(<Button onClick={onClick} loading>Save</Button>)
    expect(screen.getByRole('button')).toBeDisabled()
    expect(screen.getByRole('button')).toHaveAttribute('aria-busy', 'true')
  })
})

describe('FormField', () => {
  it('links label, hint and error to the control', () => {
    render(
      <FormField label="Email" hint="Hint text" error="Bad email" required>
        <Input />
      </FormField>,
    )
    const input = screen.getByLabelText(/Email/)
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input.getAttribute('aria-describedby')).toContain(screen.getByRole('alert').id)
    expect(screen.getByRole('alert')).toHaveTextContent('Bad email')
  })
})

describe('validators', () => {
  it('validates required, email and minLength', () => {
    expect(validate('', [required()])).toBe('This field is required')
    expect(validate('a@b', [email()])).toBeDefined()
    expect(validate('a@b.co', [email()])).toBeUndefined()
    expect(validate('abc', [minLength(5)])).toBe('Must be at least 5 characters')
  })
})

describe('Dialog', () => {
  function Harness() {
    const [open, setOpen] = useState(false)
    return (
      <>
        <button onClick={() => setOpen(true)}>open</button>
        <Dialog open={open} onClose={() => setOpen(false)} title="Hello" footer={<Button onClick={() => setOpen(false)}>Done</Button>}>
          <input aria-label="inner" />
        </Dialog>
      </>
    )
  }
  it('opens as a modal, closes on Escape and restores focus', async () => {
    render(<Harness />)
    const trigger = screen.getByText('open')
    await userEvent.click(trigger)
    const dlg = screen.getByRole('dialog', { name: 'Hello' })
    expect(dlg).toHaveAttribute('aria-modal', 'true')
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })
  it('traps Tab focus inside', async () => {
    render(<Harness />)
    await userEvent.click(screen.getByText('open'))
    const dlg = screen.getByRole('dialog')
    for (let i = 0; i < 6; i++) {
      await userEvent.tab()
      expect(dlg.contains(document.activeElement)).toBe(true)
    }
  })
  it('ConfirmDialog calls handlers', async () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    render(<ConfirmDialog open title="Sure?" description="d" onConfirm={onConfirm} onCancel={onCancel} confirmLabel="Yes" />)
    await userEvent.click(screen.getByRole('button', { name: 'Yes' }))
    expect(onConfirm).toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalled()
  })
})

describe('Tabs', () => {
  it('switches with arrow keys and exposes aria state', async () => {
    render(<Tabs items={[{ id: 'a', label: 'A', content: 'panel a' }, { id: 'b', label: 'B', content: 'panel b' }]} />)
    const a = screen.getByRole('tab', { name: 'A' })
    expect(a).toHaveAttribute('aria-selected', 'true')
    a.focus()
    await userEvent.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'B' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel')).toHaveTextContent('panel b')
  })
})

describe('Dropdown', () => {
  it('opens, navigates by keyboard, selects and closes', async () => {
    const onSelect = vi.fn()
    render(
      <Dropdown
        trigger={({ ref, ...p }) => <button ref={ref} {...p}>menu</button>}
        items={[{ id: '1', label: 'One' }, { id: '2', label: 'Two', onSelect }]}
      />,
    )
    await userEvent.click(screen.getByText('menu'))
    expect(screen.getByRole('menuitem', { name: 'One' })).toHaveFocus()
    await userEvent.keyboard('{ArrowDown}{Enter}')
    expect(onSelect).toHaveBeenCalled()
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })
})

describe('Pagination and DataTable', () => {
  it('paginates and reports range', async () => {
    const onPageChange = vi.fn()
    render(<Pagination page={2} pageSize={10} total={35} onPageChange={onPageChange} />)
    expect(screen.getByText('Showing 11–20 of 35')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Page 2' })).toHaveAttribute('aria-current', 'page')
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(onPageChange).toHaveBeenCalledWith(3)
  })
  it('shows an empty state with no rows', () => {
    render(<DataTable caption="t" columns={[{ key: 'a', header: 'A', cell: () => null }]} rows={[]} rowKey={() => 'x'} emptyTitle="Nothing" />)
    expect(screen.getByText('Nothing')).toBeInTheDocument()
  })
})

describe('theme and toast', () => {
  function Probe() {
    const { theme, resolved, setTheme } = useTheme()
    const { toast } = useToast()
    return (
      <>
        <span data-testid="t">{theme}:{resolved}</span>
        <button onClick={() => setTheme('dark')}>dark</button>
        <button onClick={() => toast({ title: 'Hi there', tone: 'success' })}>toast</button>
      </>
    )
  }
  it('applies and persists the dark theme', async () => {
    render(<ThemeProvider><ToastProvider><Probe /></ToastProvider></ThemeProvider>)
    await userEvent.click(screen.getByText('dark'))
    expect(document.documentElement).toHaveClass('dark')
    expect(localStorage.getItem('msp-theme')).toBe('dark')
    expect(screen.getByTestId('t')).toHaveTextContent('dark:dark')
  })
  it('shows a toast in a live region and can dismiss it', async () => {
    render(<ThemeProvider><ToastProvider><Probe /></ToastProvider></ThemeProvider>)
    await userEvent.click(screen.getByText('toast'))
    expect(screen.getByRole('status')).toHaveTextContent('Hi there')
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }))
    expect(screen.queryByText('Hi there')).not.toBeInTheDocument()
  })
})
