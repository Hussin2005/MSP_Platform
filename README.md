# MSP Platform

Microsoft Student Partners learning platform. Stack: React + TypeScript + Vite + Tailwind (frontend, later phase), Supabase (Auth, PostgreSQL, Storage, Edge Functions), Cloudflare Pages, GitHub.

## Status

- Phase 1 (architecture): done, see `docs/`.
- Phase 2 (database and security): migrations in `supabase/migrations/`, tests in `supabase/tests/`.
- Phase 3 (frontend foundation and design system): `src/`, see `docs/DESIGN_SYSTEM.md` and `docs/COMPONENT_STRUCTURE.md`. UI only, no dashboards or auth yet.

## Run
```
npm install
cp .env.example .env.local   # set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (anon key only)
npm run dev
npm test
npm run build
```
Cloudflare Pages: build command `npm run build`, output `dist` (SPA fallback in `public/_redirects`).

## Docs
- [Authentication and roles](docs/AUTHENTICATION.md) (Phase 4)
- [Track applications and admission](docs/APPLICATIONS.md)
- [Attendance and gamification](docs/GAMIFICATION.md)

`docs/SYSTEM_ARCHITECTURE.md`, `USER_FLOWS.md`, `TECHNICAL_DECISIONS.md`, `IMPLEMENTATION_ROADMAP.md`, `DATABASE_SCHEMA.md`, `SECURITY_MODEL.md`, `ER_DIAGRAM.md`.
