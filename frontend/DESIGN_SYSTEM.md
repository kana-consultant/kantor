# KANTOR Design System

KANTOR is a tool people keep open all day. The interface stays quiet so the work on it is easy to read: one sheet of work, one strong action per page, colour only where it carries meaning.

The source of truth is the code: tokens in `src/index.css`, their Tailwind names in `tailwind.config.ts`. This file explains how to use them.

## Layout

- **Desk and sheet.** The sidebar sits on a tinted desk (`background`). The page is one flat sheet (`surface`) with a hairline border.
- **One header per page.** Use `PageHeader`: back link, title, one sentence, status, actions. On a phone the actions move below the text.
- **Key figures** go in one `.stat-strip` with hairlines, not in a row of cards.
- **Filters** go in one `.filter-bar` directly above the list they change. They have no card of their own.
- **Views of the same page** use `ViewTabs`.
- **Facts about one record** use `DetailList` / `DetailItem`.
- A card groups things that belong together. Never put a card inside a card; use dividers.

## Colour

| Role | Tokens | Use |
|---|---|---|
| Module | `ops` blue, `hr` purple, `mkt` orange, `admin` graphite | Shows where you are and marks the main action. Use `module`, which follows the current page. |
| Meaning | `success`, `warning`, `error`, `info` | Status and feedback only. |
| Priority | `critical`, `high`, `medium`, `low` | Task and project priority. |
| Lamp | `lamp` | The lit windows in the KANTOR logo. |
| Charts | `chart-1` to `chart-6`, `chart-other` | Data series, always in this order. |

- Marketing orange and error red are different hues on purpose: a main button must never look like a delete button.
- Text is at least 4.5:1 on its surface, in light and dark mode. The `*-vivid` tones are for dots and bars, never for text.
- A status is always a dot plus a word (`StatusBadge`), never colour alone.

## Type

Hanken Grotesk for everything; Geist Mono only for code, tokens and keys. Numbers in tables and totals use `tabular-nums`.

| Class | Size | Use |
|---|---|---|
| `text-2xl` | 23/30 | Page title |
| `text-base` | 16/24 | Section title |
| `text-sm` | 15/22 | Body, labels, tables, controls |
| `text-xs` | 13/18 | Badges and secondary details |

No all-caps labels with wide tracking.

## Shape and depth

- Two radii: 8px for controls (`rounded-lg`), 12px for containers (`rounded-2xl`).
- The page is flat. Only things that float over it (menus, dialogs, drawers, toasts) cast a shadow.

## Controls

- Use the components in `src/components/ui`. `Input`, `Textarea`, `Select` and `.field-select` share one border, fill and focus style. Do not restyle them on a page.
- Controls are 36px high, and 44px with 16px text on touch screens.
- One filled button per view. Everything else is `outline` or `ghost`. Destructive actions ask first.
- Buttons that show only an icon need an `aria-label`.

## Charts

- Take axis, grid, tooltip and bar settings from `src/lib/chart-theme.ts`.
- One y-axis. Bars are at most 24px wide. No donuts.
- When there is no data, show `EmptyState` instead of empty axes.

## Motion

Short and functional: 150ms for menus and page changes. Everything respects `prefers-reduced-motion`.

The one exception is the building on the sign-in pages (`components/auth/facade-lights.ts`). People see it once in a while, so it may take its time: the lights come on floor by floor, leave the K, and a few windows keep changing after that.

## Guides

The "Panduan" button in the top bar walks people through the page they are on, one lit part at a time.

- Every menu page has a guide in `src/lib/guides.ts`. A new page gets one too. It teaches the work, not the layout: what the page is for and the order of the work, then how to fill in the form, then what the statuses mean.
- Short and friendly, the way a colleague explains it: a title that says the point, then one or two short sentences (about 90 characters). Three to six steps. Drop a step that only names what is already visible.
- Add an `example` with realistic data when it saves an explanation, `order` or `points` only for real steps or terms. Check every claim against the code: people act on it.
- A step with `opens` is about a form: the guide opens the real one, lights up the field and closes it again. It never fills in or saves anything. Give the guide a `practice`, so its last step offers the same form to try.
- If a step's part is not on the page (no permission, no data), the step is skipped.
- Parts are found by the shared components (`PageHeader`, `ViewTabs`, `.stat-strip`, `.filter-bar`, `DataTable`), by a button's text, a heading or a field label. When you rename one of those, rename it in the guide.
- "Yang baru" (`src/lib/whats-new.ts`) opens once for everyone after `WHATS_NEW_VERSION` changes. Change it only for something people would otherwise miss.

## Words

- Name a button after what it does ("Simpan kontrak", not "Submit").
- An empty state says what will appear there and how to get it.
- Use real or realistic data in examples, never lorem ipsum.
- The interface is in Indonesian. Keep an English word only when the office uses it that way too (project, task, campaign, lead, role, deadline, reimbursement).
- Show API status values through `statusLabel` (`lib/status-label.ts`), never raw.
- Show dates through `lib/date.ts`: `formatCalendarDate` for a day ("25 Des 2026"), `formatDate` and `formatDateTime` for a timestamp ("25 Des 2026, 14.05").
