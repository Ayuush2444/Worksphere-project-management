# Assessment evidence

| Assessment | Implementation and evidence | Local review status |
| --- | --- | --- |
| 01 Frontend architecture | Next.js App Router, demo role selection, role-aware navigation, reusable forms, workspace queries, responsive layout, desktop and mobile captures | Ten Chrome desktop and mobile browser checks passed for the billing build, including the role picker and billing page. Firefox and Edge did not launch in this Windows session. |
| 02 Core API | Versioned Express routes, schemas, tenant role middleware, domain services, request IDs and error envelopes | API integration tests passed with native PostgreSQL. |
| 03 PostgreSQL | Migration, tenant composite constraints, transactional updates, indexes, and seed fixtures | Native PostgreSQL 18.7 tests passed. The Compose configuration targets PostgreSQL 17. |
| 04 Auth and authorization | Session-backed JWT access, refresh rotation and replay revocation, same-origin checks, role and tenant enforcement | Auth, parallel rotation, role, and cross-tenant tests passed. |
| 05 Python processing | Installable package, streaming JSONL reader, JSON summary, CSV export, and benchmark | Unit tests and 100,000-record aggregation benchmark captured. |
| 06 FastAPI | Authenticated workload, overdue, delivery, project health and cycle-time reports | HTTPX tests and browser-to-service analytics passed. |
| 07 Live updates and queue | Tenant change stream, BullMQ worker, transactional outbox, timed reminders and job recovery | Application and browser scenarios executed locally. Redis shutdown/restart requires the container run. |
| 08 Providers | SMTP, private S3-compatible attachment storage, signed inbound calendar webhook, and Stripe sandbox subscriptions | HMAC and duplicate handling tested. SMTP recovery and attachment authorization tested against controlled doubles. Network adapter tests passed against loopback protocol fixtures. S3Mock and Mailpit started in the user's Docker session. The end-to-end provider smoke results and a Stripe sandbox checkout with real test credentials remain unconfirmed. Billing's automated suite uses a Stripe response fixture. The billing migration preserved existing tenant data on native PostgreSQL. |
| 09 Containers and environments | Multi-stage images, non-root application containers, health checks, isolated service network and persistent storage | Both Compose configurations validated. The user's full-stack Docker output showed eight running services and successful configured health checks before the billing update. |
| 10 Git collaboration | CODEOWNERS placeholder, PR and issue templates, and verification notes | Local feature-branch history is available. GitHub owner/team binding, actual reviews, and branch protection are pending. |
| 11 CI/CD | Quality, native database, browser, container, registry, staging, production and rollback workflows | Local quality gates ran. GitHub workflow runs and approval configuration are pending. |
| 12 Testing | Component, API, native database, Python, browser and container smoke suites | See the evidence index for results, coverage, and browser launch limits. |
| 13 Documentation | Express OpenAPI and Swagger UI, importable Postman collection, FastAPI-generated spec | Swagger opened in the production-mode local browser and the API documentation routes passed tests. |
| 14 Deployment | Caddy Compose overlay, deployment, backup, restore verification and readiness scripts | Deferred. Live URL, DNS, TLS, monitoring, and restore evidence require the deployment phase. |
| 15 Architecture and incidents | Architecture, ER and task-edit diagrams, incident procedures, test and recovery evidence | Duplicate work, stale writes, tenant boundary, mail failure and database timeout handling verified locally. Redis recovery is pending. |

All demonstration accounts and data are synthetic. The submission still needs a GitHub repository URL, hosted CI runs, and deployment evidence. Billing setup and sandbox evidence are tracked in [the billing guide](billing.md).

## Technical review

Start with the delivery board, open a task and show its version, then demonstrate the conflict in two browser sessions. Trace the edit through the role and tenant checks, row lock, update, history insert, outbox insert, and inbox transaction. The change stream signals browsers to refresh their data. Then demonstrate the second tenant, audit access, and the FastAPI report.
