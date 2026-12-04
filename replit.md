# Sparky

Sparky helps learners build projects with AI while understanding the coding and CS concepts behind them.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — API; use managed workflow (configured service port 8080)
- `pnpm --filter @workspace/sparky run dev` — frontend; start using its managed workflow for the configured port/base path
- `pnpm --filter @workspace/api-server test` — proxy-based server acceptance tests; `RUN_LIVE_AI=1` additionally asserts real provider success
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- Frontend: `artifacts/sparky/src`
- Backend: `artifacts/api-server/src/routes/projects.ts`, `routes/accounts.ts`, `routes/imports.ts`, `lib/run-engine.ts`, `lib/file-map.ts`, `lib/assist-policy.ts`, `lib/assist.ts`, `lib/roles.ts`, `lib/accounts.ts`, `lib/concepts.ts`, `lib/ai.ts`, `lib/store.ts`
- Database: `lib/db/src/schema/sparky.ts`; migrations in `lib/db/drizzle`
- Contract: `lib/api-spec/openapi.yaml`
- Complete setup, demo script, security, and verification limitations: `README.md`

## Architecture decisions

- Adapt the inspected Next.js repository to the provided Vite/Express artifact architecture rather than keeping duplicate servers. **Why:** shared routing and production workflows already support this split.
- Use secure opaque guest sessions, not local password authentication. **Why:** the brief explicitly permits a no-signup public demo and requires visitor isolation.
- Keep the sample plan explicitly curated and all real tutoring provider-backed. **Why:** challenge evidence must never confuse prerecorded guidance with live AI.
- Record browser receipt and display acknowledgement as server-observed boundaries, not invented browser/network timings. **Why:** the challenge requires truthful measured events.
- Preserve run inputs on failure and retry the same run. **Why:** learner work and message/result identity must survive interruption.
- Enforce guardrails server-side, never in the client. **Why:** client limits are decoration; the proxy is the only trusted boundary.
- Gate solution and generation behind a server-verified attempt, and post-check provider output for caps. **Why:** asking the model nicely is not a guarantee.
- Give concepts a stable slug identity before mastery, debt, or courses reference them. **Why:** free-text concept names cannot be joined or tracked across projects.
- Derive the credit balance from an append-only ledger scoped to the guest session or user, and reserve inside the run transaction. **Why:** a mutable total can drift, and a workspace-scoped budget would reset on logout. Refunds are explicit rows, not deletions.
- Keep `app_users.role` and `app_users.plan` in PostgreSQL as the authorization source of truth; Clerk supplies identity and email only. The bootstrap email is always an admin. **Why:** an identity provider should not be able to grant operator access through client-influenced metadata.
- Record every admin assist use as an `admin_free` ledger row with zero credits. **Why:** the demo account never depletes, but usage reporting stays truthful.
- Import public GitHub repositories by fetching the tree manifest and raw text files into `project_files`. No clone, no submodules, no execution. **Why:** source import is useful context; running untrusted code on the app server is not.

## Product

Project onboarding, expense-tracker sample, AI-generated custom plans, task concepts and completion, a Monaco file tree with tabs and per-file autosave, hint/explain/generate/solution tutoring with a deterministic project file map, an attempt gate for solution and generation, server-side output caps, and live persisted request tracing with safe failure controls. A VS Code-style shell (activity bar, explorer, tabs, status bar), pricing and usage pages, role and plan administration, and public GitHub source import are in place. “Collaborative” means learner + AI, not multiplayer. Plans gate limits; no card payment is taken.

## User preferences

- Preserve useful behavior from `sujaysun101/ai-coding-tutor`; inspect source rather than trusting its scaffold README.
- Never execute learner code on the application server.
- No multiplayer, LMS, payments, or code-execution expansion before the main flow works.
- Never claim a provider success, test, or deployment that did not happen.

## Gotchas

- The AI provider is Gemini, server-side only, configured with `GEMINI_API_KEY` and optional `GEMINI_MODEL`. Provider calls time out at 45 seconds so a hung request fails the run and refunds its reservation instead of holding a credit.
- Live provider success is not yet demonstrated end to end; the request path, attempt gate, caps, ledger charge, refund, and guest UI were verified against a local temporary PostgreSQL cluster.
- Local preview without a Clerk instance: build the web with `VITE_GUEST_ONLY=1` and start the API with `GUEST_ONLY=1`. That skips Clerk middleware, hides sign-in, and 404s admin routes. A syntactically valid dummy Clerk key is no longer required in that mode. Add `DEMO_UNLIMITED=1` alongside `GUEST_ONLY=1` to give those guest sessions unlimited assist credits for demos; each use is still logged as a zero-credit `admin_free` ledger row.
- Migrations apply to development through Drizzle and to managed production through Publish; never add startup DDL.
- The concept, assist-ledger, and assisted-debt tables require `pnpm --filter @workspace/db run push` before they exist in a database. Concept linking is best-effort so project creation still works before the push, but credit reservation fails closed with a 503 until the ledger exists. Credits are reserved at enqueue, refunded on terminal failure, and shown in the tutor header.
- Production configuration belongs to each artifact; do not create replacement workflows.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
