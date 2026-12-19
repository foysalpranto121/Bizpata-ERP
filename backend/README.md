# Bizpata ERP API: Seed Lots & QC

The backend for the **Seed Lots & QC** module of Bizpata ERP (SRS FR-PUR-05 to 07, FR-STK-06, FR-INV-01), built with FastAPI. It answers the web app's Lots & bags, Quality tests and Recall view screens and the dashboard's Seed Lots & QC panel. Everything follows the API contract in SRS 6.1: Bearer JWT, `module.action` permissions, the `{ "error": { "code", "message", "details" } }` envelope, camelCase JSON, kg as 3-decimal strings, Asia/Dhaka calendar days, and CSV export on every list.

SQLite is the local demo database. The code uses only portable SQLAlchemy, so it moves to PostgreSQL by changing `DATABASE_URL` (see [Moving to PostgreSQL](#moving-to-postgresql)); the online demo runs on Neon PostgreSQL with the same code (see [Deploying to Vercel](#deploying-to-vercel)).

## Quick start

Needs [uv](https://docs.astral.sh/uv/). It installs Python 3.13 and the dependencies by itself.

```bash
cd backend
uv sync                              # creates .venv from uv.lock
cp .env.example .env                 # then set JWT_SECRET (see below)
uv run python -m app.cli serve       # http://127.0.0.1:8100
```

On first start the API creates `data/bizpata.db`, upgrades it to the newest schema with Alembic, and loads the demo dataset. Then open:

- API docs (Swagger UI): http://127.0.0.1:8100/docs. Press **Authorize** and sign in as `tariqul` / `demo`.
- ReDoc: http://127.0.0.1:8100/redoc
- Readiness: http://127.0.0.1:8100/api/health (database, schema revision, dataset)

To see it in the ERP dashboard, start the web app in hybrid mode as well: `cd ../web` and `npm run dev:live`. See [Connecting the web app](#connecting-the-web-app).

### Demo logins

Every demo login uses the password `demo`. The web app's login page has a button for each one.

| Login | Role | What it shows for this module |
| --- | --- | --- |
| `tariqul` | MD (`*`) | Everything: suppliers, variety codes, full phone numbers, CSV export, stop/recall/reopen, record tests |
| `rubina` | QC officer | View lots, stop/recall/reopen, record tests. No supplier names, masked phones, no CSV export |
| `anwar` | Purchase officer | Like QC, plus supplier names |
| `ibrahim`, `rafiq` | Operations | View, CSV export, full numbers. Cannot change a lot's status |
| `karim`, `delwar` | Store keeper | View lots and bags only |
| `officer` | Call centre officer | No access to this module (403) |

## Command line

```bash
uv run python -m app.cli serve [--reload] [--host H] [--port P]   # start the API
uv run python -m app.cli migrate                                   # alembic upgrade head
uv run python -m app.cli seed [--password X]                       # load the demo dataset into an empty database
uv run python -m app.cli reset-db --yes                            # delete everything, migrate, seed again
uv run python -m app.cli roll-dates                                # slide demo dates forward to today
uv run python -m app.cli status                                    # settings, schema revision, row counts
uv run python -m app.cli openapi [openapi.json]                    # write the OpenAPI document
```

Checks:

```bash
uv run pytest            # 60 tests against a real migrated and seeded SQLite file
uv run ruff check .      # lint
uv run ruff format .     # format
```

## Configuration

All settings come from environment variables or `backend/.env` (`.env.example` lists and explains every one). The defaults are safe for development.

| Setting | Default | What it does |
| --- | --- | --- |
| `APP_ENV` | `development` | `development`, `demo`, `test` or `production` |
| `API_HOST`, `API_PORT` | `127.0.0.1`, `8100` | Where `serve` listens |
| `DOCS_ENABLED` | `true` | Swagger UI and ReDoc |
| `DATABASE_URL` | `sqlite:///./data/bizpata.db` | Any SQLAlchemy URL. A relative SQLite path is relative to `backend/` |
| `AUTO_MIGRATE` | `true` | Run Alembic migrations on start-up |
| `JWT_SECRET` | dev value | Token signing key. **Required in production**: at least 32 random characters |
| `ACCESS_TOKEN_HOURS` | `12` | Login lifetime (FR-PLT-01) |
| `LOGIN_MAX_ATTEMPTS`, `LOGIN_LOCKOUT_SECONDS` | `5`, `300` | Lock a login after repeated wrong passwords |
| `CORS_ORIGINS` | the Vite dev addresses | Only needed when a browser calls the API directly |
| `RETEST_WARNING_DAYS` | `7` | A retest due within this many days is flagged |
| `LOW_GERMINATION_PCT` | `80` | Below this, germination counts as low |
| `SEED_ON_STARTUP` | `true` | Load the demo dataset into an empty database |
| `DEMO_ROLLING_DATES` | `false` | Slide demo dates forward on start-up so the data never goes stale |

With `APP_ENV=production` the API refuses to start with a weak `JWT_SECRET` or with `SEED_ON_STARTUP` or `DEMO_ROLLING_DATES` switched on. To make a secret: `uv run python -c "import secrets; print(secrets.token_urlsafe(48))"`.

## API

All routes except health and sign-in need `Authorization: Bearer <token>`. Lists take `page`, `pageSize` (at most 500) and `q`, return `{ items, total, summary? }`, and return CSV with `?format=csv` (needs `reports.export`).

| Method and path | Permission | What it does |
| --- | --- | --- |
| `POST /api/auth/login` | none | `{ login, password }` → `{ token, staff, permissions }` |
| `POST /api/auth/token` | none | The same as an OAuth2 password form (Swagger's Authorize button) |
| `GET /api/auth/me` | signed in | The current session |
| `GET /api/stock/lots` | `stock.view` | Lots with latest test, bulk kg, packets left. Filters: `status` (`open`, `stopped`, `recalled`, `retest_due`), `cropId`, `varietyId` |
| `GET /api/stock/lots/{id}` | `stock.view` | One lot with arrivals, bags (FIFO rank), tests, packet batches and change history |
| `POST /api/stock/lots/{id}/status` | `stock.view` and `purchasing.edit` | Stop, recall or reopen, with a note of at least 3 characters. Each change goes to the lot's history |
| `GET /api/stock/bags` | `stock.view` | Bags with live kg and FIFO order. Filters: `lotId`, `varietyId`, `locationId`, `withStock` |
| `GET /api/purchasing/quality-tests` | `purchasing.view` | Tests, newest first. Filters: `lotId`, `latest`, `from`, `to` (an empty filter means no filter) |
| `POST /api/purchasing/quality-tests` | `purchasing.view` and `purchasing.edit` | Record a test. Every wrong field is named in `details.fields` |
| `GET /api/purchasing/recall` | `purchasing.view` | Every buyer of a lot (`lotId`) or pack batch (`batchId`), with a summary of customers, districts, invoices and packets |
| `GET /api/qc/overview` | `stock.view` or `purchasing.view` | The dashboard panel: lot counts, retests due, germination, stock, attention list, by crop, latest tests. `?date=` for an earlier day |
| `GET /api/qc/snapshot` | signed in | Lot statuses, tests and lot changes, for the web app's other screens to stay in step |
| `GET /health`, `GET /api/health` | none | Liveness and readiness |

Rules the API enforces:

- Status changes follow `open → stopped | recalled`, `stopped → open | recalled`, `recalled → open`. Anything else is `409 BAD_STATUS`. Two people changing the same lot at once get `409 CONFLICT` (optimistic locking on `lots.row_version`).
- Germination, purity and moisture are 0–100 with at most 2 decimals. The test date cannot be in the future, the retest must come after it, and the tester's name is required.
- Officers without `purchasing.view_suppliers` never see supplier names or variety codes. Phone numbers are masked (`017*****678`) without `masters.full_numbers`, in CSV too.
- `Accept-Language: bn` returns Bangla crop and district names.

Errors always look like `{ "error": { "code": "VALIDATION", "message": "...", "details": { "fields": { "germinationPct": "..." } } } }`, with codes `UNAUTHORIZED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `BAD_STATUS` and `CONFLICT` (409), `VALIDATION` (422), `TOO_MANY_ATTEMPTS` (429) and `INTERNAL` (500, with the request ID).

## How it is built

```
app/
  main.py        app factory: middleware, error handlers, start-up (migrate, seed, roll dates)
  cli.py         command line
  core/          settings, clock (Asia/Dhaka), units (mg ↔ kg, % ↔ basis points), errors, JWT and passwords, logging
  db/            declarative base with constraint naming, UTC datetimes, engine and session, migrations runner
  models/        SQLAlchemy 2 tables: identity, masters, lots, quality, sales, audit
  schemas/       Pydantic models for requests and answers (camelCase on the wire)
  services/      business rules: one module per screen, plus shared stock queries, paging, CSV, audit
  api/           routers (thin: parse, check permission, call a service) and dependencies
  seed/          demo dataset loader, date rolling, data/demo_dataset.json
alembic/         migrations (versions/ holds the schema history)
tests/           pytest suite
```

Routers stay thin and every rule lives in `services/`, so the same rule applies to the screen, the CSV and the dashboard.

### Database

24 tables, created and upgraded only by Alembic migrations.

- **People and access:** `staff`, `roles`, `role_permissions`, `role_assignments` (dated, so a role can start and end).
- **Masters:** `areas` (division → district, Bangla names), `suppliers`, `crops`, `varieties`, `selling_names`, `items` (pack sizes, MRP in poisha), `warehouse_locations`, `customers`.
- **Lots:** `lots` (sale status, note, `row_version` for optimistic locking), `lot_arrivals`, `bags`, `pack_batches`. Status changes are kept in `change_log`.
- **Ledgers:** `bag_movements` (milligrams) and `batch_movements` (packets). Stock is always the sum of the moves, never a stored counter, so it cannot drift.
- **Quality:** `quality_tests`, with percentages stored as whole basis points (84.50% = 8450) and CHECK constraints for 0–100 and retest after test.
- **Sales, for recall:** `invoices` and `invoice_allocations` (which pack batch each invoice line took packets from).
- **Audit:** `change_log` (field, before, after, why), `activity_log` (every view, change and refusal, with IP), `app_meta`.

Conventions: string keys like the rest of the ERP (`lot-38`); foreign keys, CHECK constraints and indexes on every lookup path; named constraints so migrations stay stable; UTC timestamps; calendar days as dates. The "latest test" of a lot is worked out with a window function (`ROW_NUMBER() OVER (PARTITION BY lot_id …)`). SQLite runs with foreign keys on, WAL journaling and a busy timeout.

To change the schema: edit the models, then `uv run alembic revision --autogenerate -m "what changed"`, check the file in `alembic/versions/`, and `uv run python -m app.cli migrate`.

### Security

- Passwords hashed with Argon2. Unknown logins take the same time as wrong passwords.
- JWT (HS256) carrying only the staff ID, with issuer, expiry and token ID. Permissions are read from the database on every request. A token is refused if it is tampered with, expired, or its person is deactivated.
- 5 wrong passwords lock that login for 5 minutes (`429 TOO_MANY_ATTEMPTS`).
- Every refused request is written to `activity_log` with the person, path and IP.
- CSV cells that start with `=`, `+`, `-` or `@` are escaped against spreadsheet formula injection.
- Security headers on every answer (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`), plus `X-Request-ID` and `X-Response-Time` for tracing.
- `.env` and the database file are git-ignored.

### Demo dataset

`app/seed/data/demo_dataset.json` is exported from the web app's own demo data (`cd ../web && npm run export:dataset`), so the backend and the in-browser demo hold the same lots, bags, tests, customers and invoices with the same IDs. The loader shifts every date by the days since export, so "retest due in 3 days" stays true. With `DEMO_ROLLING_DATES=true` the same shift runs on each start-up and document numbers follow the year (`INV-2026-…` becomes `INV-2027-…`).

## Connecting the web app

The web app has a hybrid mode: Seed Lots & QC goes to this API and every other screen keeps its in-browser demo data. Start both:

```bash
# terminal 1
cd backend && uv run python -m app.cli serve
# terminal 2
cd web && npm run dev:live          # http://localhost:5173
```

`web/.env.live` sets `VITE_LIVE_MODULES=lots-qc` and `API_PROXY_TARGET=http://127.0.0.1:8100`; the Vite dev server forwards `/api` here. Sign-in goes to this API too, and after sign-in and after every change the web app copies lot statuses and tests into its demo records, so the other screens (dashboard alerts, packing, sales) agree with the database. If the API is not running, the module's screens say so (`LIVE_OFFLINE`) instead of showing stale data.

## Moving to PostgreSQL

1. `DATABASE_URL=postgresql://bizpata:secret@localhost:5432/bizpata` (the `psycopg` driver is already a dependency; `postgres://` and `postgresql://` URLs are switched to it automatically)
2. `uv run python -m app.cli migrate`, then `seed` for demo data.

No code changes are needed: the SQLite pragmas only apply to SQLite URLs.

## Deploying to Vercel

The API runs as one Vercel Python function (`[tool.vercel] entrypoint = "app.main:app"` in `pyproject.toml`) in the `sin1` region (`vercel.json`), next to a Neon PostgreSQL database from the Vercel Marketplace. `.vercelignore` keeps `.env`, `data/`, `tests/` and caches out of the upload.

| Variable | Value | Why |
| --- | --- | --- |
| `DATABASE_URL` | set by the Neon integration (pooled) | |
| `DATABASE_NULL_POOL` | `true` | Serverless instances come and go; Neon's pooler keeps the connections |
| `APP_ENV` | `demo` | Production mode refuses seeding and rolling dates |
| `JWT_SECRET` | 48+ random characters | |
| `AUTO_MIGRATE`, `SEED_ON_STARTUP` | `false` | The schema and data are loaded once, from a computer (below) |
| `DEMO_ROLLING_DATES` | `true` | Keeps "retest due in 3 days" true as the days pass; the anchor row is locked so two instances cannot both roll |

First deployment (already done for `bizpata-erp-api` in team `pranto21`):

```bash
vercel link --project bizpata-erp-api
vercel integration add neon --meta region=sin1
vercel env add JWT_SECRET production        # and the other variables above
vercel env pull ../.vercel-prod.env --environment=production   # keep it out of git
DATABASE_URL="<DATABASE_URL_UNPOOLED from that file>" APP_ENV=demo uv run python -m app.cli seed
vercel deploy --prod
```

Later deployments are `vercel deploy --prod`. A schema change needs `migrate` with the unpooled URL before the deploy; `reset-db --yes` with the same URL puts the online demo data back as it started.
