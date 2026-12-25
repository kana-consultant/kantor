# Testing Guide

Backend logic is covered by unit tests. The frontend is checked with TypeScript, ESLint and a production build. GitHub Actions runs all of it on every pull request.

## What Is Covered

### Backend unit tests

Current automated backend coverage focuses on:

- IP rate limiting middleware
- Tenant base URL resolution for multi-tenant links
- WhatsApp helper logic:
  - template rendering
  - phone normalization
  - cron parsing
- Date-only parsing shared across HRIS and marketing forms
- Mail delivery settings normalization and feature gating
- Subscription monthly/yearly cost helpers
- Reimbursement attachment filtering and cleanup helpers
- HRIS overview payroll aggregation from encrypted salary values

Run all backend tests:

```bash
cd backend
go test ./...
```

## Frontend verification

Type check, lint and production build:

```bash
cd frontend
npm ci
npm run typecheck
npm run lint
npm run build
```

The lint rules also keep interface text and dates consistent; see `frontend/DESIGN_SYSTEM.md`.

## CI workflow

GitHub Actions runs:

- backend unit tests with `go test ./...`
- frontend type check, lint and production build

On `main` the same workflow also builds the production system and, when automatic deployment is enabled, deploys it.

Workflow file:

- `.github/workflows/deploy.yml`

## Next testing targets

The current suite is intentionally focused on core business logic. Good next additions:

- repository tests with PostgreSQL fixtures or testcontainers
- API handler tests for auth, reimbursement, and tracker flows
- browser-level regression tests for critical authenticated pages
