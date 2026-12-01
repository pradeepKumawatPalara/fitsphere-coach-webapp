# Spec · D01 Repo and tooling

| | |
|---|---|
| **Status** | 🟡 Draft, as built on 1 Dec 2026. Marked Done in the sheet. |
| **Decisions** | CW-ADR-006 (React + Vite + TypeScript), CW-ADR-007 (hosting and CI/CD), CW-ADR-015 (testing and quality), CW-ADR-016 (Claude Code) |
| **Risk tier** | Low |

## Tasks

| ID | Task | Built here |
|---|---|---|
| D01.1 | Repo, workspaces, strict TypeScript, ESLint, Prettier | `package.json`, `api/package.json`, `eslint.config.js`, `tsconfig.app.json` |
| D01.2 | Spec-driven scaffold: CLAUDE.md, docs tree | `CLAUDE.md`, `docs/DECISIONS.md` |
| D01.3 | ADRs: web stack, hosting, release | `docs/adr/CW-ADR-006-*`, `CW-ADR-007-*` |
| D01.4 | GitHub: protected main, PR template, CI | **none in this repo** |
| D01.5 | Local Supabase, `.env.example`, secrets out of git, DB check script | `.env.example`, `api/.env.example`, `.gitignore` |

## What exists
- Web app: Vite + React + TypeScript strict, Tailwind v4, shadcn/ui, TanStack Router and Query, Vitest, Playwright. The API lives in `api/` (Fastify).
- Commands: `dev`, `build`, `typecheck`, `lint`, `test`, `test:e2e`.
- Config only through env files; no secrets in the repo.

## Gaps
- The sheet describes a Next.js monorepo with `apps/` and `packages/`; the repo is Vite + React with `api/`. Check where the sheet and repo differ.
- No `.claude/rules`, no `/feature-*` commands, no CI workflow, no `db:check` script.
