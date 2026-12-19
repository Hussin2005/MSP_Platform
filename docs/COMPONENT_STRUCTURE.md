# Frontend structure (Phase 3)

```
src/
  main.tsx, App.tsx        entry and route table (createBrowserRouter)
  index.css                design tokens and base styles
  components/ui/           reusable primitives (barrel: index.ts)
  components/              shared composites: PageHeader, FeaturePlaceholder, icons
  layouts/                 AppLayout, Sidebar, MobileNav, Topbar, Logo
  pages/                   route pages (Overview, module pages, Notifications, Settings, DesignSystem, NotFound)
  features/                feature modules: theme, toast, navigation (navConfig)
  hooks/                   useDisclosure, useLocalStorage, usePersistedState / usePersistedPage / useClampPage (remembered filters and pages), useMediaQuery, useOnClickOutside, useFormState
  services/                supabase.ts (lazy client, anon key only)
  lib/                     cn (class merge), env (typed env access)
  types/                   shared types
  utils/                   format, validators
  test/                    vitest setup and tests
```

## Rules
- `components/ui` has no knowledge of features or Supabase.
- Pages compose layouts and components; data access goes through `services/` and `features/` (from Phase 4).
- Navigation is data-driven from `features/navigation/navConfig.ts`; add a route there and in `App.tsx`.
- Breadcrumbs come from each route's `handle.crumb`.
- List filters, searches, sorts and open tabs use `usePersistedState`, so they survive a refresh and coming back from a detail page (see ADR-013).
- Only the Supabase URL and **anon** key are used in the browser (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`). Never put a service role key in frontend code or env.

## Routes
`/`, `/tracks`, `/assignments`, `/attendance`, `/leaderboard`, `/notifications`, `/settings`, `/design-system`, and a 404. Module pages are honest placeholders; no fake data.

## Adding a feature
Create `src/features/<name>/`, add its page in `pages/`, register in `navConfig.ts` and `App.tsx`, add tests.

## Commands
`npm run dev`, `npm test`, `npm run build`, `node scripts/visual-check.mjs` (screenshots and console check; needs Chrome and `npm i --no-save puppeteer-core`).
