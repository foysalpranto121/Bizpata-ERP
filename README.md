# Bizpata ERP

| Folder | What it is |
| --- | --- |
| [`web/`](web/README.md) | The React web app: all 52 screens, English and Bangla, with an in-browser demo server |
| [`backend/`](backend/README.md) | The FastAPI backend. First module: **Seed Lots & QC** (lots, bags, quality tests, recall, dashboard panel), on SQLite locally and PostgreSQL when deployed |

## Online demo

| What | Address |
| --- | --- |
| Web app (hybrid: Seed Lots & QC live, other screens demo data) | https://bizpata-erp-topaz.vercel.app |
| API | https://bizpata-erp-api.vercel.app (docs at [`/docs`](https://bizpata-erp-api.vercel.app/docs), health at [`/api/health`](https://bizpata-erp-api.vercel.app/api/health)) |

Both run on Vercel; the API's database is Neon PostgreSQL (Singapore). See [Deploying to Vercel](backend/README.md#deploying-to-vercel).

## Run the Seed Lots & QC demo

Needs [uv](https://docs.astral.sh/uv/) and Node.js 22. On Windows, `.\start-demo.ps1` opens both servers in their own windows. By hand:

```bash
# terminal 1: the API on http://127.0.0.1:8100 (docs at /docs)
cd backend
uv sync
uv run python -m app.cli serve

# terminal 2: the web app on http://localhost:5173
cd web
npm install
npm run dev:live
```

Log in as **QC officer** (`rubina`) or **MD** (`tariqul`); every demo login uses the password `demo`. Seed Lots & QC (menu items marked **Live**, and Part 08 on the dashboard) runs on the real database; the other screens show demo data.

`uv run python -m app.cli reset-db --yes` (in `backend/`) puts the demo data back as it started.
