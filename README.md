<div align="center">

<img src="logo.svg" alt="KANTOR" width="360" />

### All-in-One Internal Company Platform

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Go 1.25+](https://img.shields.io/badge/Go-1.25+-00ADD8.svg)](https://go.dev/dl/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB.svg)](https://react.dev/)
[![PostgreSQL 16](https://img.shields.io/badge/PostgreSQL-16-4169E1.svg)](https://www.postgresql.org/)
[![Docker](https://img.shields.io/badge/Docker-Ready-2496ED.svg)](https://www.docker.com/)

**KANTOR** is an open-source internal company platform that combines operational workflow, HRIS (Human Resources), and marketing management into a single application. Built for small to mid-size teams that need projects, client invoices, employee data, finance and marketing campaigns in one place. The interface is in Indonesian.

[Features](#features) &bull; [Demo](#demo) &bull; [Quick Start](#quick-start) &bull; [Documentation](#documentation) &bull; [Contributing](#contributing) &bull; [Custom Support](#custom-support)

</div>

---

## Demo

All names and numbers in these recordings are made up.

### Hari ini and page guides

The first page after sign-in collects your tasks, the approvals waiting for you and the deadlines that are close. **Panduan**, on every page, opens the real form and explains it field by field.

<div align="center">
  <img src="assets/demo-today.gif" alt="The Hari ini page, quick search, and a page guide on reimbursements" width="860" />
</div>

### Projects: board, timeline and contract

<div align="center">
  <img src="assets/demo-projects.gif" alt="A task moved on the kanban board, then the project timeline and its contract" width="860" />
</div>

### Client invoices

<div align="center">
  <img src="assets/demo-invoices.gif" alt="An invoice drafted from a SOW milestone, issued, and shown as a PDF" width="860" />
</div>

### HRIS

<div align="center">
  <img src="assets/demo-hris.gif" alt="Employees, the finance dashboard, subscriptions and an employee loan" width="860" />
</div>

### Marketing

<div align="center">
  <img src="assets/demo-marketing.gif" alt="The marketing summary with leads per stage, the campaign board, and leads that need a follow-up" width="860" />
</div>

### Activity Tracker

<div align="center">
  <img src="assets/demo-tracker.gif" alt="Active hours for one person, active time per person across the team, and site categories" width="860" />
</div>

---

## Features

### Everyday use

- **Hari ini** &mdash; One page with your own tasks, approvals waiting for your decision, leads without a follow-up, and close deadlines
- **Page guides (Panduan)** &mdash; A step-by-step walkthrough on every page. It opens the real form, highlights each field, then hands over so you can try it. It never fills in or saves anything
- **Quick search** &mdash; <kbd>Ctrl</kbd>/<kbd>&#8984;</kbd> + <kbd>K</kbd> opens any page you have access to, and finds employees, projects and leads
- **Light and dark theme**, and a layout that works on phones

### Operational Module

- **Project Management** &mdash; Full CRUD with status, priority, dates, and team member assignment
- **Kanban Board** &mdash; Drag-and-drop tasks, on phones too, with customizable columns per project, custom fields, labels, priority, assignees and due dates. New tasks can be assigned automatically, in turn or to the least busy member
- **Timeline and Contract** &mdash; Tasks on a timeline against the contract period. Record each client revision against the agreed quota; one past the quota is marked as outside the contract, with its extra cost
- **Client Invoices** &mdash; Drafted from SOW milestones or by hand, numbered when issued, emailed as a PDF, with partial payments and withheld tax recorded until paid
- **Legal Documents** &mdash; Freelance and subcontract agreements, SOW, SLA and BAST generated from templates, with a reusable list of parties
- **VPS and Domain Monitor** &mdash; Uptime checks, DNS checks, WHOIS sync, and renewal reminders (servers from 7 days before, domains from 30)
- **Activity Tracker** &mdash; Chrome Extension (Manifest V3) with 30-second heartbeat, idle detection, domain categorization, and productivity scoring. Includes privacy consent workflow and offline queue
- **WhatsApp Broadcast** &mdash; Template-based messaging via [WAHA](https://waha.devlike.pro/), per-tenant WA settings, scheduled broadcasts, automated reminders (task due, overdue, weekly digest), DB-backed rate limiting, and delivery tracking
- **Discord Digest** &mdash; A daily summary of everyone's open tasks, sent to your Discord bot

### HRIS Module

- **Employee Management** &mdash; Employee profiles, department structure, avatars, bank details, SSH keys, LinkedIn
- **Compensation** &mdash; Salary and bonus records with AES-256-GCM encryption at rest (bank account numbers and identity data too). Historical tracking with audit logging that redacts amounts and secrets
- **Subscription Tracking** &mdash; Tool/service subscriptions with renewal alerts (H-30, H-7, H-1) and cost aggregation
- **Finance & Outcome** &mdash; Income and outcome tracking with customizable categories, approval workflow, 12-month trend analysis, and CSV/Excel export
- **Reimbursements** &mdash; Submission with receipt upload, approval workflow (submitted &rarr; approved/rejected &rarr; paid), attachment management
- **Employee Loans (Kasbon)** &mdash; Request, approval, disbursement and installments with transfer proofs. Loans the company takes from others are tracked the same way
- **HR Documents** &mdash; Monthly payslips (Slip Gaji) and employment contracts (PKWT + NDA/HKI) generated from DOCX templates, converted to PDF by LibreOffice inside the backend (no separate converter sidecar service), and emailed through a dedicated Gmail account. Encrypted snapshots, numbering, void &amp; reissue, and an HR-only permission set. See [HRIS documents](docs/hris-documents.md)

### Marketing Module

- **Campaign Kanban** &mdash; Stage lanes that each organization can rename, add and reorder, with briefs, attachments, metrics and leads per campaign
- **Ads Metrics** &mdash; Manual input with auto-calculated CPR, ROAS, CTR, CPC, CPM. Per-campaign comparison and platform trend analysis
- **Leads Pipeline** &mdash; Nine stages from first contact to won or lost, on a board or in a table, with the source of each lead (cold reach included), bulk CSV import, and an activity log per lead
- **Lead Follow-ups** &mdash; A lead without activity for 3 days (adjustable) is marked, and its sales person is reminded on working days
- **Website Form to Leads** &mdash; A public endpoint that turns contact-form submissions into leads, with spam and email-domain checks. See [public lead intake](docs/public-lead-intake.md)

### Foundation

- **Authentication** &mdash; JWT-based with access tokens (15m) + refresh tokens (7d). Account lockout after failed attempts
- **RBAC** &mdash; Granular role-based access control with module-scoped permissions (`module:resource:action`). 5 standard roles: super_admin, admin, manager, staff, viewer
- **Multi-Tenancy** &mdash; PostgreSQL Row-Level Security (RLS) with per-tenant data isolation. One database, multiple organizations, completely separated data
- **MCP Server** &mdash; Lets Claude and other AI clients work with KANTOR through personal access tokens. A token has exactly the permissions of its user. See [MCP server](docs/mcp.md)
- **Notification Center** &mdash; In-app notifications with unread counters, SSE-based realtime updates, and browser notifications when the tab is inactive
- **Protected File Access** &mdash; Uploads are served through authenticated utility endpoints with permission and ownership checks
- **Audit Logging** &mdash; All state-changing operations logged for compliance and traceability
- **Data Encryption** &mdash; Sensitive data (salaries, bonuses) encrypted at rest with AES-256-GCM. Supports key rotation

---

## Tech Stack

| Layer           | Technology                                                       |
| --------------- | ---------------------------------------------------------------- |
| **Backend**     | Go 1.25, Chi router, pgx v5, golang-migrate                      |
| **Frontend**    | React 19, Vite, TanStack Router & Query, Tailwind CSS, shadcn/ui |
| **Database**    | PostgreSQL 16 with Row-Level Security                            |
| **State**       | Zustand (client), TanStack Query (server)                        |
| **Forms**       | React Hook Form + Zod validation                                 |
| **Charts**      | Recharts                                                         |
| **Documents**   | excelize (Excel), gofpdf (PDF), LibreOffice (DOCX to PDF)        |
| **Drag & Drop** | @dnd-kit                                                         |
| **Extension**   | Chrome Manifest V3                                               |
| **Deployment**  | Docker Compose with nginx, or NixOS                              |

---

## Quick Start

### Prerequisites

- [Docker](https://docs.docker.com/get-docker/) Engine 24+ and Docker Compose v2
- [Git](https://git-scm.com/)

### 1. Clone the repository

```bash
git clone https://github.com/kana-consultant/kantor.git
cd kantor
```

### 2. Configure environment

```bash
cp .env.example .env
```

Edit `.env` and set your secrets. For local development, the defaults work out of the box.

### 3. Start the stack

```bash
docker compose up --build -d
```

### 4. Open the app

```
http://localhost:3000
```

Demo accounts (created by `cd backend && go run ./cmd/seed`):

| Role             | Email                           | Password       |
| ---------------- | ------------------------------- | -------------- |
| Super Admin      | `superadmin@kantor.local`       | `Password123!` |
| Ops Staff        | `staff.ops@kantor.local`        | `Password123!` |
| Ops Viewer       | `viewer.ops@kantor.local`       | `Password123!` |
| Marketing Staff  | `staff.marketing@kantor.local`  | `Password123!` |
| Marketing Viewer | `viewer.marketing@kantor.local` | `Password123!` |

> **Note:** Run `cmd/seed` only against local/staging databases — the demo accounts use a publicly known password.

---

## Development

### Backend

```bash
cd backend
go build ./cmd/server
./server
```

Requires a running PostgreSQL instance. Set `DATABASE_URL` in your environment.

### Frontend

```bash
cd frontend
npm install
echo "VITE_API_BASE_URL=http://localhost:8080/api/v1" > .env
npm run dev -- --port 3000
```

The app calls the backend at `VITE_API_BASE_URL`. Port 3000 matches the default `CORS_ORIGINS` in `.env.example`; to use another port, add it there.

### Full Stack (Docker)

```bash
docker compose up --build -d

# View logs
docker compose logs -f backend

# Restart after code changes
docker compose up --build -d backend
```

### Automated Verification

```bash
# Backend unit tests
cd backend
go test ./...

# Frontend type check, lint and production build
cd ../frontend
npm ci
npm run typecheck
npm run lint
npm run build
```

See [Testing Guide](docs/testing.md) for the current automated coverage and CI workflow.

---

## Project Structure

```
kantor/
├── backend/
│   ├── cmd/                 # server, seed (demo accounts), mcp (local MCP proxy)
│   ├── internal/
│   │   ├── app/             # Router setup, initialization, background jobs
│   │   ├── auth/            # JWT generation & validation
│   │   ├── config/          # Environment & config loading
│   │   ├── handler/         # HTTP handlers (admin, auth, hris, marketing, operational, wa)
│   │   ├── middleware/      # Auth, RBAC, CORS, tenant, logging
│   │   ├── model/           # Data models
│   │   ├── repository/      # Database queries (clean SQL, no ORM)
│   │   ├── service/         # Business logic layer
│   │   ├── rbac/            # Role & permission seeding, caching
│   │   ├── tenant/          # Multi-tenancy resolver
│   │   ├── dto/             # Request/response DTOs
│   │   ├── docgen/          # DOCX templates and PDF conversion
│   │   ├── mcp/             # MCP server for AI clients
│   │   ├── security/        # AES-GCM encryption utilities
│   │   └── export/          # CSV/Excel export helpers
│   └── migrations/          # SQL migration files (up/down pairs)
├── frontend/
│   ├── src/
│   │   ├── routes/          # TanStack Router file-based routes
│   │   ├── components/      # UI components (ui/, shared/, layout/, guide/, and per feature)
│   │   ├── hooks/           # Custom React hooks (useAuth, useRBAC, etc.)
│   │   ├── services/        # API client functions per module
│   │   ├── stores/          # Zustand stores (auth, sidebar)
│   │   ├── types/           # TypeScript interfaces
│   │   └── lib/             # Utilities, constants, API client
│   └── nginx.conf           # Reverse proxy config
├── extension/               # Chrome Extension (Manifest V3) for activity tracking
├── docs/                    # Documentation
├── nix/, module.nix         # NixOS packages and module
├── docker-compose.yml       # Full stack orchestration
├── Dockerfile.backend       # Multi-stage Go build → Alpine
├── Dockerfile.frontend      # Node build → nginx:alpine
└── .env.example             # Environment variable template
```

### Architecture

```
Handler → Service → Repository → PostgreSQL (with RLS)
```

- **Handler**: HTTP request parsing, input validation, JSON responses
- **Service**: Business logic, orchestration, error handling
- **Repository**: Pure SQL queries via pgx — no ORM

RBAC is enforced at both the API middleware level and the frontend via permission gates.

---

## Configuration

### Environment Variables

See [`.env.example`](.env.example) for the full list. Key variables:

| Variable                 | Required | Description                                            |
| ------------------------ | -------- | ------------------------------------------------------ |
| `DATABASE_URL`           | Yes      | PostgreSQL connection string                           |
| `JWT_SECRET`             | Yes      | HMAC signing key for JWTs (min 32 chars in production) |
| `DATA_ENCRYPTION_KEY`    | Yes      | AES-256-GCM key for sensitive data encryption          |
| `CORS_ORIGINS`           | No       | Comma-separated allowed origins                        |
| `TENANTS`                | No       | Tenant definitions: `name\|slug\|domain1,domain2`      |
| `APP_URL`                | No       | Public base URL used for deep links in WA messages and notifications |
| `TRACKER_RETENTION_DAYS` | No       | Activity tracker data retention (default: 90)          |
| `APP_TIMEZONE`           | No       | Time zone of the business day, for reminders and "today" (default: `Asia/Jakarta`) |

The HR document features (payslips, contracts) need no extra variables. LibreOffice is
auto-detected for PDF conversion (install it, e.g. `brew install --cask libreoffice`, and
restart the backend), its profile goes to the user cache dir, and with
`APP_ENV=development` document email is captured by Mailpit at `localhost:1025` instead of
Gmail. `SOFFICE_BIN`, `DOCUMENT_LO_PROFILE_DIR` and `DOCUMENT_MAIL_DEV_SMTP_ADDR` are
optional overrides (`off` disables PDF or the capture); Admin > Pengaturan > Email Dokumen
shows the effective status. See [HRIS documents](docs/hris-documents.md).

WhatsApp runtime settings are no longer configured from environment variables.
WAHA endpoint, API key, session name, rate limits, and schedules are stored per tenant in `tenant_wa_configs` and managed from the WA Broadcast settings page.

### Multi-Tenancy

KANTOR supports multi-tenancy via PostgreSQL Row-Level Security. Each tenant is resolved from the `Host` header, and all data is automatically isolated.

```env
# Single tenant (default)
TENANTS=MyCompany|mycompany|localhost

# Multiple tenants
TENANTS=Company A|company-a|kantor.company-a.com;Company B|company-b|kantor.company-b.com
```

### Health Checks

| Endpoint       | Purpose                                    |
| -------------- | ------------------------------------------ |
| `GET /healthz` | Liveness check — always returns 200        |
| `GET /readyz`  | Readiness check — verifies DB connectivity |

---

## Documentation

| Document                               | Description                                                             |
| -------------------------------------- | ----------------------------------------------------------------------- |
| [Architecture Overview](docs/architecture.md) | Runtime architecture, multi-tenancy, notifications, extension, and WA integration |
| [Deployment Guide](docs/deployment.md) | Production deployment with Docker Compose or NixOS, TLS, backups, document engine, and security checklist |
| [HRIS Documents](docs/hris-documents.md) | Payslips and employment contracts: setup, HR flows, numbering, legal and data-protection notes |
| [MCP Server](docs/mcp.md) | Connecting Claude and other AI clients, access tokens, and the available tools |
| [Public Lead Intake](docs/public-lead-intake.md) | Sending website contact-form submissions to Marketing > Leads |
| [Design System](frontend/DESIGN_SYSTEM.md) | Colours, layout, components and wording rules for the interface |
| [Testing Guide](docs/testing.md) | Automated backend tests, frontend checks, and CI workflow |
| [Contributing](CONTRIBUTING.md)        | Development setup, project rules, PR guidelines, and commit style       |
| [Security Policy](SECURITY.md)         | Vulnerability reporting instructions                                    |
| [Code of Conduct](CODE_OF_CONDUCT.md)  | Community standards (Contributor Covenant v2.1)                         |
| [License](LICENSE)                     | MIT License                                                             |

---

## Roadmap

- [x] Project management with kanban board
- [x] RBAC with module-scoped permissions
- [x] HRIS: employees, compensation (encrypted), departments
- [x] Finance tracking with approval workflow
- [x] Reimbursement system with attachments
- [x] Subscription tracking with renewal alerts
- [x] Marketing campaigns, ads metrics, leads pipeline
- [x] WhatsApp broadcast via WAHA
- [x] Chrome extension activity tracker
- [x] Audit logging
- [x] CSV/Excel export
- [x] Multi-tenancy with PostgreSQL RLS
- [x] Notification center (in-app + browser)
- [x] Email notifications (forgot password, task assignment, reimbursement status, weekly digest)
- [x] Protected file access
- [x] Payslips, employment contracts and legal documents
- [x] VPS and domain monitoring
- [x] Employee loans (kasbon)
- [x] MCP server for AI clients
- [x] Project contracts, timeline and revision quota
- [x] Client invoices
- [x] Lead follow-up reminders and website form intake
- [x] New interface with page guides, quick search and phone layout
- [ ] Dashboard analytics with custom widgets
- [ ] API documentation (OpenAPI/Swagger)
- [x] Automated test suite
- [ ] Self-service tenant onboarding and settings
- [ ] English interface and per-user time zone
- [ ] Better production extension distribution/update flow
- [ ] Plugin/integration system

---

## Contributing

We welcome contributions! Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

```bash
# Fork and clone
git clone https://github.com/<your-username>/kantor.git
cd kantor

# Start the dev environment
cp .env.example .env
docker compose up --build -d

# Make changes, test, and submit a PR
```

### Contribution Areas

- **Bug Fixes** &mdash; Report and fix issues
- **New Features** &mdash; Propose and implement new modules or enhancements
- **Documentation** &mdash; Improve guides, add examples, translate
- **UI/UX** &mdash; Design improvements, accessibility, mobile responsiveness
- **Testing** &mdash; Extend unit tests, integration tests, and browser regression coverage beyond the current automated suite
- **Translations** &mdash; Localization support

---

## Custom Support

Need help with deployment, customization, or extending KANTOR for your organization? We offer custom support for:

- **WhatsApp Integration** &mdash; Custom WAHA setup, automated workflows, multi-session WhatsApp broadcast
- **Activity Tracker** &mdash; Custom Chrome extension deployment, domain categorization, productivity reporting
- **Multi-Tenancy Setup** &mdash; Domain configuration, tenant onboarding, data migration
- **Custom Modules** &mdash; Build new features tailored to your business needs
- **Deployment & Infrastructure** &mdash; Production setup, CI/CD pipeline, monitoring

### Contact Us

Reach out via WhatsApp for inquiries:

**PERFECT10 Official** &mdash; [Chat on WhatsApp](https://wa.me/628216957827?text=Hai%20saya%20...%2C%20dari%20...%2C%20mau%20informasi%20lebih%20lanjut%20tentang%20custom%20support%20dari%20KANTOR)

> Template message:
>
> ```
> Hai saya ..., dari ..., mau informasi lebih lanjut tentang custom support dari KANTOR
> ```

---

## License

This project is licensed under the MIT License &mdash; see the [LICENSE](LICENSE) file for details.

---

## Acknowledgments

- [Go](https://go.dev/) &mdash; Backend runtime
- [React](https://react.dev/) &mdash; Frontend framework
- [TanStack](https://tanstack.com/) &mdash; Router & Query
- [PostgreSQL](https://www.postgresql.org/) &mdash; Database with RLS
- [shadcn/ui](https://ui.shadcn.com/) &mdash; UI component library
- [Tailwind CSS](https://tailwindcss.com/) &mdash; Utility-first CSS
- [WAHA](https://waha.devlike.pro/) &mdash; WhatsApp HTTP API
- [@dnd-kit](https://dndkit.com/) &mdash; Drag and drop
- [Recharts](https://recharts.org/) &mdash; Charts and data visualization

---

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=kana-consultant/kantor&type=Date&theme=dark" />
  <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=kana-consultant/kantor&type=Date" />
  <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=kana-consultant/kantor&type=Date" />
</picture>

<div align="center">

**KANTOR** &mdash; Operational. HRIS. Marketing. All in one.

Made with care by [PERFECT10](https://perfect10.id)

[Back to Top](#kantor)

</div>
