# Bizpata ERP: web app

The React web app for Bizpata ERP (SRS section 6.2), for PC and phone browsers. It follows the SRS and the Figma design, which are kept outside this repository (next to it as `../doc/` and `../Figma/` on the development PC).

**Status:** every one of the 52 menu screens is built, in English and Bangla, and the MD has a floating AI agent on every screen (see below). The first backend module, **Seed Lots & QC** (FastAPI, in `../backend`), is connected: run `npm run dev:live` to serve its screens and the dashboard's Part 08 panel from the real database (see [Hybrid demo](#hybrid-demo-with-the-seed-lots--qc-backend)). With mocks on, every other `/api` call is answered in the browser by a demo server that checks permissions and validates input like the real one should.

**Not included:** the Android field app (SRS 6.3). It has been put off for now. This folder holds the web app only.

## Run it

Needs Node.js 22.

```bash
npm install
npm run dev        # http://localhost:5173 with demo data
npm run dev:live   # the same, with Seed Lots & QC on the FastAPI backend (start it first)
npm run check      # type-check, lint and tests
npm run build      # production build in dist/ (no demo data, no mock code)
npm run build:demo # demo build in dist/: runs on demo data alone, for a public preview
```

To use the real backend, copy `.env.example` to `.env.local`, set `VITE_USE_MOCKS=false`, and set `API_PROXY_TARGET` to the backend's address.

### Hybrid demo with the Seed Lots & QC backend

`npm run dev:live` runs in mode `live` (`.env.live`): `VITE_LIVE_MODULES=lots-qc` sends the Seed Lots & QC calls (lots, bags, quality tests, recall, `/api/qc/*`) and sign-in through the dev server's proxy to `API_PROXY_TARGET` (`http://127.0.0.1:8100`). Every other screen keeps the in-browser demo data. Start the backend first:

```bash
cd ../backend && uv run python -m app.cli serve
```

How it works (`src/mocks/live.ts`):

- The demo server's handlers for the live routes pass the request on to the backend unchanged and return its answer.
- Sign-in uses the backend's signed token; the demo routes read only the person's ID from it (the same `staff-N` IDs in both).
- After sign-in and after every change, the bridge copies the backend's lot statuses, tests and lot change log (`GET /api/qc/snapshot`) into the demo records. Screens still on demo data, such as the dashboard alerts, packing and sales, then agree with the database.
- If the backend is not running, those screens show "The Seed Lots & QC server is not answering" (`503 LIVE_OFFLINE`) instead of stale numbers.

In this mode the top strip says which module is live, the menu marks its screens **Live**, and the dashboard's Part 08 panel shows a **Live** badge. `npm run build:live` and `npm run preview:live` build and serve the same mode. `npm run export:dataset` writes the demo data to `../backend/app/seed/data/demo_dataset.json`, which is what the backend seeds from.

### Demo on Vercel

`vercel.json` makes Vercel build the hybrid demo (`npm run build:live`, mode `live`, see `.env.live`), forward `/api/*` and `/health` to the backend on Vercel (`https://bizpata-erp-api.vercel.app`), and send every other page address to `index.html`, so links such as `/accounts/reports` open directly. Seed Lots & QC and sign-in then run on the real API and database; every other screen answers in the browser with made-up data. If the backend moves, change the two rewrite destinations.

For the browser-only demo with no backend at all, set `"buildCommand": "npm run build:demo"` and drop the two API rewrites. The real ERP stays on-premise (SRS 2.4); build it with `npm run build`.

### Demo logins

Any password works in the pure demo; in the hybrid demo (`npm run dev:live`) every demo login uses the password `demo`. The login decides whose view you see; the login page has a button for each of these.

| Login | Person | What the view shows |
| --- | --- | --- |
| `tariqul` | MD | Everything, including real stock, costs and suppliers |
| `officer` | Call centre officer | The officer view: shown stock only, no supplier names or costs, masked phone numbers |
| `nasrin` | Call centre head | Call centre, CRM reports, message templates |
| `mahmuda` | Accounts officer | Accounts, COD settlement, bank reconciliation |
| `selina` | HR & admin officer | Attendance, payroll, claims, assets |
| `rubina` | QC officer | Lots, quality tests, recall; can stop, recall or reopen a lot and record tests |
| `karim` | Store keeper | Lots and bags, read only |

Other demo staff (`kamrul` dispatch, `anwar` purchase, …) work too. An unknown login opens as the MD. The demo data lives in browser memory and starts fresh on every page reload.

## Screens

Every screen is in `BUILT` in `src/app/router.tsx`, under the path the menu gives it in `src/layout/navigation.ts`. "Step" is the SRS 3.0 build order for the first module.

| Menu | Screen | Path | SRS |
| --- | --- | --- | --- |
| Dashboard | Overview | `/dashboard` | FR-INS-01, FR-INS-08 |
| | Approval inbox | `/dashboard/approvals` | FR-TSK-06, FR-INS-08 |
| | Suggestions corner | `/dashboard/suggestions` | FR-INS-02, FR-INS-03 |
| WooCommerce & COD | Import web orders | `/woo/import` | FR-WEB-01, INT-11 |
| | COD settlement | `/woo/cod` | FR-DSP-05, FR-ACC-05 |
| Sales & Dispatch | Orders (step 4) | `/sales/orders` | FR-SAL-01, 04, 07, 09, 11, FR-ONE-02, 03 |
| | Drafts | `/sales/drafts` | FR-SAL-02, 03 |
| | Bulk print (step 5) | `/sales/bulk-print` | FR-SAL-10, FR-ONE-04, 05 |
| | Dispatch queue (step 6) | `/sales/dispatch` | FR-DSP-01 to 05, 09, FR-ONE-06 |
| | Returns (step 7) | `/sales/returns` | FR-DSP-06 |
| Packing & Repacking | Packing jobs (step 2) | `/packing/jobs` | FR-STK-04, 05, 06, 10 |
| | Repacking (step 2) | `/packing/repacking` | FR-STK-03, 10 |
| | Re-sticker | `/packing/resticker` | FR-STK-08 |
| | Label print (step 2) | `/packing/labels` | FR-STK-10 |
| Seed Lots & QC | Real stock (step 2) | `/lots/real-stock` | FR-STK-01, 02, 09 |
| | Shown stock (step 3) | `/lots/shown-stock` | FR-AVL-01 to 04, FR-STK-07, FR-ONE-01 |
| | Lots & bags (step 2) | `/lots/lots` | FR-PUR-02, FR-STK-06, 10 |
| | Products & prices (step 1) | `/lots/products` | FR-MST-04 |
| | Quality tests | `/lots/quality` | FR-PUR-05, 06 |
| | Recall view | `/lots/recall` | FR-PUR-07 |
| Purchase & LC | Purchase orders (step 2) | `/purchase/orders` | FR-PUR-01 |
| | Import board | `/purchase/import-board` | FR-PUR-08 |
| | Goods receipts (step 2) | `/purchase/receipts` | FR-PUR-01, 03 |
| | Bills & landed cost | `/purchase/costing` | FR-PUR-03, 04 |
| Accounting & Books | Day book | `/accounts/day-book` | FR-ACC-05, 10 |
| | Cash & bank | `/accounts/cash-bank` | FR-ACC-05, 07 |
| | Vouchers (step 8) | `/accounts/vouchers` | FR-ACC-01, 02, 04 |
| | Bank reconciliation (step 8) | `/accounts/bank-reconciliation` | FR-ONE-07 |
| | Financial reports | `/accounts/reports` | FR-ACC-05, 09 |
| | Month close | `/accounts/month-close` | FR-ACC-06 |
| CRM & SIP Calls | Call desk | `/crm/desk` | FR-CRM-01, 02, 03, 10 |
| | My day | `/crm/my-day` | FR-CRM-08 |
| | Customers (step 1) | `/crm/customers` | FR-MST-01, 02, FR-PLT-08 |
| | Leads | `/crm/leads` | FR-CRM-04, 05 |
| | Calling lists | `/crm/lists` | FR-CRM-06 |
| | Focus campaigns | `/crm/campaigns` | FR-CRM-07 |
| | Call reports | `/crm/reports` | FR-CRM-09 |
| Sowing Calendar | Sowing windows | `/sowing/windows` | FR-AVL-06, 07 |
| | Suitability lookup | `/sowing/lookup` | FR-AVL-08, FR-WEB-02 |
| HR (Rise Nova) & Tasks | Tasks | `/hr/tasks` | FR-TSK-01, 02, 03, 07 |
| | Targets | `/hr/targets` | FR-TSK-04, 05 |
| | Attendance | `/hr/attendance` | FR-HR-01 |
| | Payroll | `/hr/payroll` | FR-HR-02, 03, 04 |
| | Claims & loans | `/hr/claims` | FR-HR-05 |
| | Assets | `/hr/assets` | FR-HR-06, 07, 08 |
| Settings | General | `/settings/general` | FR-PLT-10 |
| | Staff, roles & teams (step 1) | `/settings/staff` | FR-PLT-01, 02, 03 |
| | Areas & warehouse (step 1) | `/settings/areas` | FR-MST-03, 05 |
| | Print defaults | `/settings/print` | FR-PLT-10, FR-SAL-10 |
| | Message templates | `/settings/templates` | FR-MSG-02 |
| | Module health | `/settings/health` | FR-PLT-09 |
| | Activity & change log | `/settings/activity` | FR-PLT-04, 05, 06, 13 |

## The MD's AI agent

A seed with a face floats in a bottom corner of every screen for anyone holding `insights.agent`. Only the MD (role with `*`) has it in the demo; give it to another role in Settings → Roles. Drag it to either side; it remembers where. Its badge counts the things that need action now, and once a session it says so in a bubble. It opens a panel with three views:

- **Review:** what needs the MD today, most urgent first, then all 12 parts of the business (imports, quality, real stock, packing, shown stock, sales, dispatch, money, calls, sowing windows, team, system), each with its figures and status.
- **Diagram:** how seed moves through those parts, with a live count on each arrow; arrows that need attention move faster and change colour. Each status also has its own icon and word. A box opens its details. It runs across in a wide panel and top to bottom in the narrow panel and on phones, and lists the same flows in words under the drawing.
- **Chat:** questions by typing or voice, answered with figures, small charts, a link to the screen that acts, and follow-up questions. "What about this page?" is answered for the screen that is open.

The server does the thinking; the browser only shows it. The routes are `GET /api/insights/agent/review`, `POST /api/insights/agent/ask` (`{ text, page }`) and `POST /api/insights/agent/listen` (the recorded audio as the body). The backend must keep these rules, which the demo answers in `src/mocks/routes/agent.ts` already follow:

- **Read-only** (FR-INS-04). The agent writes nothing except an `ask` line in the activity log for each question (FR-INS-05). It points to the screen where a person acts.
- **Only what the asker may see.** Each part needs its own view permission. Without it, the part is left out of the review and the chat says so.
- **The asker's language.** Every sentence comes from the server in the `Accept-Language` language, with Bangla digits in Bangla.
- **When the AI computer is off**, `ask` answers `503 AI_OFF` (FR-INS-06), but the review and diagram keep working: they read the records directly. A switched-off module shows as "Switched off".

**Voice never leaves the company's machines** (SRS 2.4, NFR-SEC-03; `src/features/agent/voice.ts`):

- **Speech to text** happens in one of two places. Either the browser does it on this computer (the Web Speech API with `processLocally`; the browser may first offer a one-time download of its speech pack), or the office AI computer does it through `/listen` (Whisper, as for call recordings in FR-INS-07). The browser's cloud recognizer is never used.
- **Reading answers aloud** uses only voices installed on the computer (`localService`). Online voices are skipped. Windows has English voices. For Bangla, a Bangla voice must be installed; until then the speaker button says why it can't read.
- **The demo** has no AI computer, so `/listen` answers `NOT_IN_DEMO`.

The conversation is kept in browser memory only and clears on reload; the server keeps the record.

## Stack

| Part | Choice | Why |
| --- | --- | --- |
| Build | Vite, React 19, TypeScript (strict) | An internal app behind a login needs no server rendering |
| Data | TanStack Query | Each panel loads, retries and fails on its own (FR-INS-01, NFR-PRF-02) |
| Routing | React Router | Each screen is loaded only when first opened |
| Styling | Tailwind CSS, theme tokens from Figma | `src/styles/index.css` is the single source of colours, fonts and radii |
| Charts | Recharts | Line and donut charts with hover tooltips |
| Fonts | Inter, Plus Jakarta Sans, JetBrains Mono, Noto Sans Bengali | Bundled with the app: nothing loads from the internet (SRS 2.4: on-premise only) |
| Demo API | MSW | Answers `/api` in the browser while the backend is not connected |
| Tests | Vitest | `src/**/*.test.ts` |

## Rules the code follows

These come from the SRS. New screens must keep them.

- **Screens call only the API** (SRS 2.4). Every route is in `src/api/endpoints.ts`, and every request goes through `src/api/client.ts`, which adds the login token and turns `{ error: { code, message } }` replies into an `ApiError`.
- **Money is whole poisha, never a float** (NFR-INT-04). Show it with `fmt.money()` or `fmt.moneyCompact()`, and read typed amounts with `parseTakaInput()`. Never divide money yourself. `poishaToChartTaka()` is only for chart scales.
- **All dates are Asia/Dhaka.** Use `todayInDhaka()`, `dhakaDay()` and `fmt.date()`, never `new Date().toISOString()` for a calendar day.
- **Every screen word is in `src/i18n/messages.ts`**, in English and Bangla side by side (NFR-USE-04). Stock words (real stock, shown stock, lot …) come from `src/i18n/glossary.ts`. Get words with `t('key')`. Numbers passed to `t()` are formatted for the language automatically (Bangla digits in Bangla).
- **Permissions are named `module.action`** (FR-PLT-02). `useAuth().can('reports.export')` checks one permission, and `canModule('sales')` checks any permission in a module. Menu sections, pages (`PAGE_PERMS` in `navigation.ts`) and dashboard panels hide when the officer may not use them. The server still checks every request.
- **Officers never see supplier names, supplier codes or costs** (NFR-SEC-02), and see shown stock, not real stock. The server leaves those fields out, so screens must work when they are missing.
- **Phone numbers are masked** unless the officer holds `masters.full_numbers` (FR-PLT-08). The server masks them, CSV exports included.
- **A change that needs a reason uses `ReasonDialog`,** and the server writes it to the change log (FR-PLT-05), which Settings → Activity & change log shows.
- **Lists keep their filters in the address** (`usePagedList`, `useTabParam`, `useOpenParam`), so a reload or a shared link shows the same view.
- **Tables keep their columns on phones and scroll sideways** (NFR-USE-02): `DataTable` takes a `minWidth`. Never stack rows into cards.
- **No cloud AI** (SRS 2.4). AI answers come from the office AI computer through the API; speech is turned into text on the user's computer or the office AI computer, and only voices installed on the computer read answers aloud.
- **A failing part never breaks the page.** Wrap each panel's data in `<QueryState>`: it shows a skeleton while loading and an error card with Retry on failure. A switched-off module (`MODULE_OFF`) or AI computer (`AI_OFF`) gets a plain "switched off" or "not connected" message.

## Where things are

```text
src/
  api/          client, endpoints, error messages; response shapes in types/ (one file per area)
  app/          router: BUILT maps each menu path to its screen
  auth/         login page, session and permissions
  components/   shared pieces: Button, DataTable, Tabs, Toolbar, Modal, ReasonDialog, QueryState, form fields …
  features/
    common/     FormModal, list hooks (usePagedList …), lookups, small UI pieces
    dashboard/  overview (one file per panel in panels/), approval inbox, suggestions
    agent/      the MD's floating AI agent: launcher, panel, review, diagram, chat, voice
    sales/ stock/ purchasing/ accounts/ crm/ sowing/ hr/ masters/ platform/ settings/
                one folder per menu area
    module/     PlannedPage: shown for a menu path with no screen in BUILT
  hooks/        app-wide hooks
  i18n/         messages (all screen words), glossary, number/money/date formatting
  layout/       app shell, sidebar, icon rail, top bar, watermark, menu (navigation.ts)
  mocks/        demo backend, used only when VITE_USE_MOCKS=true:
                db.ts (tables), seed.ts (demo data), routes/<area>.ts (answers), demo.test.ts
  styles/       Tailwind theme with the Figma colours and fonts
```

## Adding a screen

1. Add its words to `src/i18n/messages.ts` (both languages).
2. Add its API calls to `src/api/endpoints.ts` and their shapes to `src/api/types/<area>.ts`.
3. Build it under `src/features/<area>/`.
4. Add its path to the menu in `src/layout/navigation.ts` (with `PAGE_PERMS` if it needs a narrower permission than its section) and register it in `BUILT` in `src/app/router.tsx`.
5. Add demo answers in `src/mocks/routes/<area>.ts` so the screen runs before the backend route exists, and a check in `src/mocks/demo.test.ts` for any rule the server must enforce.

## Open points

- **API route names.** The routes in `src/api/endpoints.ts` are working names. Check them against `docs/DEVELOPER_GUIDE.md` in the backend repository (SRS R6) and change only that file. Login (`POST /api/auth/login`) follows SRS 6.1. `GET /api/auth/me` is assumed for restoring a session after a reload.
- **Demo answers are not the backend.** `src/mocks/` shows what each screen expects: fields, filters, error codes and permission checks. The real backend must enforce the same rules; the browser only hides what an officer may not use.
- **Language per user.** The language is saved in the browser. The SRS asks for it per user, so once the backend stores the preference, load it at login.
- **Green text contrast.** White text on the Figma leaf green (`#6CA61D`), used in the Part chips and the active menu item, is below the usual 4.5:1 contrast for small text. It matches the design today. If staff find it hard to read, darkening the green slightly would fix it.
