# WorkSphere

WorkSphere is a multi-tenant project workspace with a delivery board, access-controlled collaboration, status-driven rules, and project analytics.

## Local setup on Windows

The repository expects Node.js 24 and Python 3.11 or newer. All install commands below put packages and downloads under the repository.

```powershell
New-Item -ItemType Directory -Force .runtime/temp | Out-Null
$env:TEMP = (Resolve-Path .runtime/temp).Path
$env:TMP = $env:TEMP
$env:NPM_CONFIG_CACHE = Join-Path $PWD '.runtime/npm'
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $PWD '.runtime/browsers'
$env:NEXT_TELEMETRY_DISABLED = '1'
npm.cmd ci --no-fund
python -m venv .venv
.\.venv\Scripts\python.exe -m pip --cache-dir .runtime/pip install --upgrade "pip>=26.2" "setuptools>=84.1"
.\.venv\Scripts\python.exe -m pip --cache-dir .runtime/pip install -r services/analytics/requirements-test.txt
```

### Quick preview

Open three terminals in the project directory. Run one command block per terminal.

```powershell
$env:ANALYTICS_TOKEN = 'local-analytics-secret-3812-distinct'
.\.venv\Scripts\python.exe -m uvicorn worksphere_analytics.api:app --app-dir services/analytics --port 8000
```

```powershell
node tests/preview.mjs
```

```powershell
$env:NEXT_TELEMETRY_DISABLED = '1'
npm.cmd run dev
```

Visit [localhost:3000](http://localhost:3000). Use `maya@orchard.example` with password `Orchard-demo-2026!`. The same fixture password works for `jules@orchard.example` (manager), `sam@orchard.example` (member), `nina@orchard.example` (auditor), `alex@haven.example` (second organization), and `admin@worksphere.example` (platform administrator).

The quick preview seeds an embedded PostgreSQL database in memory and runs the real Express routes and FastAPI analytics. Restarting the preview resets the data. Use a fresh PostgreSQL database with `TEST_DATABASE_URL` to run the same preview over a native server. Redis, outbound email, and file storage require the full stack below. Test credentials are synthetic and guarded from the production startup path.

### Full local stack

Copy `.env.example` to `.env` and replace the placeholders. Set `WEB_ORIGIN=http://localhost:3000`. Use a URL-safe application database password. If Docker is available, follow its existing storage configuration. The commands below use Docker-managed storage for images and volumes.

```text
docker compose -f compose.yaml -f compose.local.yaml up -d --build --wait
docker compose -f compose.yaml -f compose.local.yaml exec -T -e ALLOW_DEMO_SEED=1 api node apps/api/seed.mjs
```

The mail sandbox is available at [localhost:8025](http://localhost:8025). Object storage stays on the container network. The API applies versioned database migrations under a PostgreSQL advisory lock. Use `apps/api/bootstrap.mjs` with the four `BOOTSTRAP_*` values in a fresh staging or production database. See the [deployment guide](docs/deployment.md).

## Verification

```powershell
npm.cmd run lint
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
Push-Location services/analytics
..\..\.venv\Scripts\python.exe -m pytest -q
Pop-Location
npm.cmd audit --audit-level=high
```

Use `TEST_DATABASE_URL` with an **empty, disposable** native PostgreSQL database for the API suite. The suite adds fixture and test records. To run browser tests against the preview or full stack, install the Playwright browsers using the repository-local path configured above, then run `npm.cmd run e2e`. Set `SAVE_EVIDENCE=1` to capture screenshots from the desktop and mobile scenarios. The same browser suite exercises Chrome, a mobile Chrome viewport, and Firefox.

## Reference

- [Assessment evidence and status](docs/assessment.md)
- [Architecture and concurrency](docs/architecture.md)
- [Deployment, rollback, backup and restore](docs/deployment.md)
- [Incident drills](docs/incidents.md)
- [Stripe sandbox subscriptions](docs/billing.md)
- [OpenAPI](docs/openapi.json) and [Postman collection](docs/WorkSphere.postman_collection.json)
- [Captured screenshots and test logs](evidence/README.md)

The running Core API has Swagger UI at `/api/docs`. The internal analytics service publishes its FastAPI-generated Swagger UI at `/docs` and OpenAPI at `/openapi.json`.
