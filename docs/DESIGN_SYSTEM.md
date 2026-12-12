# Design system (Phase 3)

Live reference: run the app and open `/design-system`.

## Principles
Microsoft-inspired (Fluent-like): calm blue brand, neutral surfaces, clear hierarchy, minimal decoration, keyboard and screen-reader friendly.

## Branding
The MSP-CU logo is the real mark (supplied Dec 12, 2026). The files live in `public/`:
`brand/mark.png` (mark only, 200px, used in the header/sidebar at 32px), `brand/logo.png` (mark plus the MSP-CU wordmark, shown large on the sign-in and sign-up pages), `favicon.ico` plus `icons/favicon-16/32/48.png`, and the home-screen icons `icons/apple-touch-icon.png` (180px), `icons/icon-192.png`, `icons/icon-512.png` and `icons/icon-512-maskable.png` (declared in `public/manifest.webmanifest`).

The source artwork is a JPEG on a flat navy `#101624` background. It is used as a **tile**: the mark is not cut out to transparency, because the dark areas inside it (the hole of the donut, the gaps between the nodes) are part of the design and would turn light on a light theme. Instead the tile is drawn with rounded corners and a hairline ring (`ring-black/10` on light, `ring-white/15` on dark) so it reads as one deliberate mark on both themes. The small icons are generated from the same artwork (cropped to the mark, flat colours snapped to the brand palette, then downsampled), never by letting the browser shrink the 200px JPEG.

### Brand blue in the UI

The interface blue is taken from the logo. The mark's palette is navy `#101624`, blue `#0AA3F0`, green `#85B109` and orange `#F55023`. Only the blue drives the UI; the green and orange stay in the artwork, because status colours (`success`, `warning`, `danger`) already own those jobs and adding the logo's green and orange to controls would turn the interface multicoloured.

The logo blue `#0AA3F0` is too light to be used as-is on a white page: white text on it measures 2.8:1, and as link text on white it measures 2.8:1, both under the 4.5:1 needed for normal-size text. So the light theme uses the same hue darkened to `#0774AB` for both filled buttons and link text. The dark theme uses the logo blue itself, because there it is the light element: links read at 6.8:1 on the page background and the dark navy label `#061424` on a filled button reads at 6.6:1.

| Token | Light | Dark | Notes |
| --- | --- | --- | --- |
| `--brand` | `#0774AB` | `#0AA3F0` | 5.1:1 with white text and 5.1:1 as text on white (4.7:1 on `surface-2`) in light; the logo blue itself in dark |
| `--brand-hover` | `#066595` | `#45BCF7` | darker on light, lighter on dark |
| `--brand-active` | `#05557D` | `#76CDF9` | pressed state, same direction |
| `--brand-soft` | `#EAF7FD` | `#12303F` | subtle background: active nav item, brand badge |
| `--brand-soft-fg` | `#07567E` | `#8ED3F6` | text on `brand-soft`; 7.3:1 light, 8.4:1 dark |
| `--brand-fg` | `#FFFFFF` | `#061424` | label on a filled brand button |

`--info` and `--info-soft` follow the brand values. All of these live in `src/index.css`; change them there, never in components.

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
