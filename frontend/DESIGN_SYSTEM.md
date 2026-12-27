# KANTOR Design System

KANTOR is a tool people keep open all day. The work sits on white cards on a pale background, each module has its own colour, and every page has one strong action.

The source of truth is the code: tokens in `src/index.css`, their Tailwind names in `tailwind.config.ts`. This file explains how to use them.

## Layout

- **Everything sits on a white card.** Sidebar, top bar, header, filters, tables and boards are `surface` cards with a border and `shadow-card` on the pale `background`. Nothing the user reads or fills in sits directly on the background; section titles and buttons may.
- **Sidebar.** "Hari ini" comes first, then the search, then the modules. All modules are open until someone closes one; that choice is remembered.
- **One header per page.** Use `PageHeader`: back link, title, one sentence, status, actions. The back link, a person's photo (`avatar`) and all buttons go inside it. On a phone the actions move below the text.
- **Key figures of a page** use `StatCard`: a coloured top edge, a label in capitals and an icon tile. Figures of one record use `.stat-strip`.
- **Filters** go directly above the list they change: `.filter-bar` when they fit on one line, otherwise `.filter-panel` with the search and buttons in `.filter-top` and the rest in even columns in `.filter-grid`.
- **Views of the same page** use `ViewTabs`.
- **Facts about one record** use `DetailList` / `DetailItem`.
- A card groups things that belong together. Never put a card inside a card; use dividers. Boards are the exception, see below.

## Boards

The project, campaign and lead boards look the same.

- A column is a white card: border, `shadow-card`, title and count on top.
- A task, campaign or lead is a white card without a border, lifted only by `shadow-task` (`shadow-task-hover` under the pointer). In dark mode it is one step lighter than its column.
- Boxes inside a card or column (chips, quick add, empty spots) use `surface-muted`.

## Colour

| Role | Tokens | Use |
|---|---|---|
| Module | `ops` blue `#0065FF`, `hr` purple `#6554C0`, `mkt` orange `#FF5630`, `admin` graphite | Shows where you are and marks the main action. Use `module`, which follows the current page. |
| Meaning | `success`, `warning`, `error`, `info` | Status and feedback only. |
| Priority | `critical`, `high`, `medium`, `low` | Task and project priority. |
| Lamp | `lamp` | The lit windows in the KANTOR logo. |
| Charts | `chart-1` to `chart-6`, `chart-other` | Data series, always in this order. |

- Marketing orange and error red are different hues on purpose: a main button must never look like a delete button.
- Text is at least 4.5:1 on its surface, in light and dark mode. The `*-vivid` tones are for dots and bars, never for text.
- A status is always a dot plus a word (`StatusBadge`), never colour alone.

## Type

Inter for text, Sora for titles and large figures, JetBrains Mono only for code, tokens, document numbers and keys. Numbers in tables and totals use `tabular-nums`.

| Class | Size | Use |
|---|---|---|
| `text-3xl` | 26/34 | Page title (`text-2xl` on a phone) |
| `text-base` | 16/24 | Section title |
| `text-sm` | 15/22 | Body, labels, tables, controls |
| `text-xs` | 13/18 | Badges and secondary details |

Capitals are only for the module name above a page title and the labels of `StatCard`.

## Shape and depth

- Two radii: 12px for controls (`rounded-lg`), 20px for cards (`rounded-2xl`).
- Cards cast a soft shadow (`shadow-card`), items on a board a tighter one (`shadow-task`). Menus, dialogs, drawers and toasts float highest.

## Controls

- Use the components in `src/components/ui`. `Input`, `Textarea`, `Select` and `.field-select` share one border, fill and focus style. Do not restyle them on a page.
- Controls are 40px high (36px in rows and small buttons), and 44px with 16px text on touch screens.
- One filled button per view, in the colour of the module. Everything else is `secondary`, `outline` or `ghost`; each of them still looks like a button. Deleting uses `dangerSoft` and asks first.
- Buttons that show only an icon need an `aria-label`.

## Charts

- Take axis, grid, tooltip and bar settings from `src/lib/chart-theme.ts`.
- One y-axis. Bars are at most 64px wide.
- Keep the charts a page already has: people look for them. Parts of a whole use `DonutBreakdown`, which lists every part with its amount below the donut. A thing that shows in two charts keeps its colour in both.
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
- Parts are found by the shared components (`PageHeader`, `ViewTabs`, `.stat-strip`, `.filter-bar`, `.filter-panel`, `DataTable`), by a button's text, a heading or a field label. When you rename one of those, rename it in the guide.
- "Yang baru" (`src/lib/whats-new.ts`) opens once for everyone after `WHATS_NEW_VERSION` changes. Change it only for something people would otherwise miss.

## Words

- Name a button after what it does ("Simpan kontrak", not "Submit").
- An empty state says what will appear there and how to get it.
- Use real or realistic data in examples, never lorem ipsum.
- The interface is in Indonesian. Keep an English word only when the office uses it that way too (project, task, campaign, lead, role, deadline, reimbursement).
- Show API status values through `statusLabel` (`lib/status-label.ts`), never raw.
- Show dates through `lib/date.ts`: `formatCalendarDate` for a day ("25 Des 2026"), `formatDate` and `formatDateTime` for a timestamp ("25 Des 2026, 14.05").
