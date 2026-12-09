# Design system (Phase 3)

Live reference: run the app and open `/design-system`.

## Principles
Microsoft-inspired (Fluent-like): calm blue brand, neutral surfaces, clear hierarchy, minimal decoration, keyboard and screen-reader friendly.

## Status of branding
The brand blue (about `#0F6CBD`) and the "M" mark are **placeholders**. Final logo and colors have not been provided. Changing them means editing the CSS variables in `src/index.css` and `src/layouts/Logo.tsx`.

## Tokens
Defined in `src/index.css` as RGB channel CSS variables (`--brand`, `--bg`, `--surface`, `--surface-2`, `--border`, `--fg`, `--fg-muted`, `--brand-soft`, `--success`, `--warning`, `--danger`, ...), with a `.dark` override. `tailwind.config.js` maps them to utilities (`bg-surface`, `text-fg-muted`, `border-border`, `bg-brand/10` etc). Never hardcode hex colors in components.

## Themes
`ThemeProvider` (`src/features/theme`) supports `light`, `dark`, `system`. The choice is stored in `localStorage` key `msp-theme` and applied as a `dark` class on `<html>`. An inline script in `index.html` sets it before first paint to avoid a flash.

## Typography and spacing
System UI font stack (Segoe UI first). Scale: H1 30px, H2 24px, H3 18px, body 14px, caption 12px. Spacing uses the Tailwind 4px scale. Radius: 6px controls, 8-12px cards and dialogs.

## Responsive
Breakpoint `lg` (1024px): the sidebar is persistent and collapsible above it; below it a drawer (`MobileNav`) opens from the top bar. Tables scroll horizontally inside their card. No page-level horizontal overflow (checked at 390px on every route).

## Accessibility
Skip-to-content link, visible focus rings, landmarks (`nav` Main, Breadcrumb), `aria-current` on active links, dialog `role="dialog"` with `aria-modal`, focus trap, Escape to close and focus restore, menus and tabs with arrow-key navigation, toasts in a live region, `FormField` wires label, hint and error with `aria-describedby` and `aria-invalid`. Reduced-motion is respected.

## RTL and language
English only for now. Layout uses logical properties (`ms-`, `me-`, `ps-`, `start-`, `end-`) so RTL can be enabled later by setting `dir="rtl"`. It is **not enabled and no i18n library is installed**, pending the product decision.

## Components
Buttons (primary, secondary, ghost, danger, sizes, loading, icon), Input, Textarea, Select, Checkbox, FormField, Card, Badge, Avatar, Tabs, DataTable, Pagination, Dialog, ConfirmDialog, Dropdown, Breadcrumbs, Skeleton, EmptyState, Spinner, Toasts. Forms: `useFormState` with validators in `src/utils/validators.ts`.

## Sorting lists
Every list can be sorted, and the same comparator is used everywhere (`src/lib/sort.ts`).

- **Tables**: a `Column` with a `sortValue` accessor gets a clickable heading. The first click sorts by that column (`sortFirst` picks `asc` or `desc`, e.g. dates and numbers start newest/highest first), the next click flips it, and `aria-sort` reports the state. Blank values always sort last. `DataTable` sorts the rows it is given; when a page slices rows into pages itself, it sorts the full list with `sortRows` and passes `sort` / `onSortChange` so the order holds across pages.
- **Server-paged tables** (`admin_list_users`, `admin_email_deliveries`, `admin_auth_emails`) take the sort column and direction as arguments, so the whole set is ordered before the page is cut. Those tables pass `manualSort` so `DataTable` never reorders the page it received.
- **Card and list layouts** use `SortSelect` (a labelled "Sort by" picker) with `sortRows`. "As listed" keeps the order the database returned.
- Lists that carry their own order on purpose are not sortable: the leaderboard (ranked by points), a track's sessions and materials (the instructor arranges them and can reorder them), and the analytics breakdown with subtotal rows.
