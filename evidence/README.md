# Local verification evidence

## Screenshots and recording

- [Desktop delivery board](screenshots/desktop-02-delivery-board.png) and [mobile delivery board](screenshots/mobile-02-delivery-board.png)
- [Task details](screenshots/desktop-03-task-details.png), [new task](screenshots/desktop-08-new-task.png), and [stale edit](screenshots/desktop-14-stale-edit.png)
- [Projects](screenshots/desktop-09-projects.png), [teams](screenshots/desktop-10-teams.png), and [milestones](screenshots/desktop-11-milestones.png)
- [Analytics](screenshots/desktop-04-analytics.png), [automation rules](screenshots/desktop-05-automations.png), and [audit history](screenshots/desktop-06-audit-log.png)
- [Auditor](screenshots/desktop-07-auditor.png), [platform administration](screenshots/desktop-12-platform-admin.png), and [Swagger UI](screenshots/desktop-13-swagger.png)
- [Five-minute narrated walkthrough](worksphere-walkthrough.mp4) with [English captions](worksphere-walkthrough.srt) and [chapter transcript](worksphere-walkthrough-transcript.md)
- [Original short demo clip](worksphere-demo.webm)

## Verification records

- [Native PostgreSQL tests and coverage](node-postgres-tests.txt)
- [Python tests](python-tests.txt), [aggregation benchmark](analytics-benchmark.json), [sample JSON report](sample-report.json), and [overdue CSV](sample-overdue.csv)
- [Chrome browser tests](browser-tests.txt) and [Firefox launch attempt](browser-firefox.txt)
- [Production-mode build](production-build.txt), [development smoke](development-smoke.txt), [standalone startup](standalone-smoke.txt), and [Compose configuration](compose-config.txt)
- [Node dependency scan](npm-audit.txt) and [Python dependency scan](python-audit.txt)

Docker Desktop engine access was denied. The captured browser runs exercised the native PostgreSQL API, real FastAPI service, and a production-mode Next.js build. The Redis, S3 and SMTP container checks, hosted GitHub runs, public DNS and HTTPS, and live restore verification still require their target environments.
