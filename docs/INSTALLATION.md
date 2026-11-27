# Installation

Requirements: Node.js 22+, npm, a Supabase project (free tier), `psql` (only to apply migrations from a terminal).

```
git clone https://github.com/Hussin2005/MSP_Platform.git && cd MSP_Platform
npm ci
cp .env.example .env.local     # set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (public key only)
npm run dev                    # http://localhost:5173
npm test                       # unit tests
npm run build                  # type check + production build into dist/
```

Database: apply every file in `supabase/migrations/` in file-name order (see `docs/DEPLOYMENT.md`, "Database migrations").
First admin: sign up in the app, confirm the email, then run `select public.bootstrap_first_admin('<that email>');` as the database owner (SQL editor). Everyone else is made instructor by an admin invite and student by default.
