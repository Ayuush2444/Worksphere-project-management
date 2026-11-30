# Architecture and data ownership

```mermaid
flowchart LR
  Browser --> Proxy[Caddy HTTPS reverse proxy]
  Proxy --> Web[Next.js App Router]
  Proxy --> Core[Express REST API and change stream]
  Core --> DB[(PostgreSQL)]
  Core --> Storage[(Private S3 bucket)]
  Core --> Analytics[FastAPI analytics]
  DB --> Relay[Node outbox relay]
  Relay --> Redis[(Redis / BullMQ)]
  Redis --> Worker[BullMQ worker]
  Worker --> DB
  Worker --> Analytics
  Worker --> Mail[SMTP sandbox or provider]
```

Next.js owns presentation and exposes a same-origin proxy in development. Express owns business rules and all authoritative writes. FastAPI computes reports from validated task projections and has no database credentials. PostgreSQL stores accounts, memberships, domain records, audit events, jobs and the latest analytics snapshot. Redis coordinates job delivery. Object storage holds private files while PostgreSQL holds their tenant-scoped metadata.

## Domain model

```mermaid
erDiagram
  USERS ||--o{ MEMBERSHIPS : has
  ORGANIZATIONS ||--o{ MEMBERSHIPS : contains
  ORGANIZATIONS ||--o{ INVITATIONS : issues
  USERS ||--o{ SESSIONS : opens
  ORGANIZATIONS ||--o{ PROJECTS : owns
  ORGANIZATIONS ||--o{ TEAMS : owns
  TEAMS ||--o{ TEAM_MEMBERS : contains
  MEMBERSHIPS ||--o{ TEAM_MEMBERS : joins
  PROJECTS ||--o{ MILESTONES : plans
  PROJECTS ||--o{ TASKS : tracks
  MEMBERSHIPS o|--o{ TASKS : assigned
  MILESTONES o|--o{ TASKS : groups
  TASKS o|--o{ TASKS : parent
  TASKS ||--o{ COMMENTS : has
  TASKS ||--o{ ATTACHMENTS : has
  ORGANIZATIONS ||--o{ ACTIVITY : records
  ORGANIZATIONS ||--o{ WORKFLOW_RULES : defines
  ORGANIZATIONS ||--o{ OUTBOX : owns
  MEMBERSHIPS ||--o{ NOTIFICATIONS : receives
```

The Node service uses parameterized queries through `pg`. Composite tenant foreign keys protect cross-record links such as a task-to-project, member-to-team, and task-to-subtask. Application queries require a tenant predicate and live membership. A platform administrator can manage organizations and assign an owner. To access project data, the account must also have a membership in that organization. Owners manage invites and job recovery, managers manage delivery records, members can advance tasks assigned to them, and auditors have read access.

## Concurrent task edit and notification flow

```mermaid
sequenceDiagram
  participant A as First editor
  participant B as Second editor
  participant API as Express
  participant SQL as PostgreSQL
  participant Worker as BullMQ worker
  A->>API: PATCH task with version 7
  B->>API: PATCH task with version 7
  API->>SQL: Lock task and verify version
  API->>SQL: Commit version 8, history and outbox together
  API-->>A: 200 with version 8
  API->>SQL: Recheck after acquiring task lock
  API-->>B: 409 STALE_TASK
  Worker->>SQL: Lock outbox row and insert unique inbox event
  Worker->>SQL: Mark completed in same transaction
```

A task change records relevant before and after fields. Task updates and their outbox events commit atomically. Retried internal jobs use the same outbox key and complete under a database row lock. Reminder jobs check the current task version before sending. The relay polls unfinished outbox records so a Redis outage or lost queue record can be recovered. SMTP acceptance can be ambiguous after disconnect. Email has one automatic attempt, a stable Message-ID, and owner-triggered recovery; check provider logs before retrying.

The change stream carries a generic invalidation signal scoped to the tenant and reconnects regularly so authorization is rechecked. It is in-process and the supplied configuration runs one API replica. A shared event transport and distributed rate limiter would be needed before horizontal scaling. The audit table is append-only through the API. The database role owns the application's schema for migrations, so independent database-level tamper resistance is outside this implementation.

## Limits and trade-offs

- The board and administrative feeds use capped offset pages and indexed organization-first ordering. Board search filters the current page. There is no claim of optimized deep pagination.
- Live analytics accepts up to 10,000 tasks. The JSONL utility streams larger exports, retaining grouped counters in memory and writing overdue rows incrementally. Grouping memory grows with distinct projects and assignees.
- File uploads cap request size at 5 MiB. Private objects download as attachments. Failed metadata writes attempt object cleanup. Plan object reconciliation and malware scanning before accepting untrusted files in a public deployment.
- Calendar integration verifies and deduplicates signed inbound events. The Team subscription uses Stripe-hosted sandbox checkout and the customer portal. Stripe's signed events reconcile organization subscription state, and project features are available to both plans.
