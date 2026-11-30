# WorkSphere video walkthrough

English narration transcript for the five-minute demo.

## 00:00 · Meet WorkSphere

WorkSphere brings project planning, task delivery, and team collaboration into one workspace. I am signing in as Maya, the owner of Orchard Studio. The delivery board groups work by stage. Across the top, the summary counts the tasks currently in view. Watch how this same workspace changes when we sign in with a different role.

## 00:30 · Organize the work

Projects group work around an outcome. Atlas Launch is one project, and Field Research is another. A team organizes the people who collaborate, while a milestone gives a project a named checkpoint. An owner or manager can create these records. On the board, selecting a project narrows the task list. Owners can invite teammates by email and select their role.

## 01:00 · Create and advance a task

Let us create a task for Atlas Launch. A task can have a description, priority, assignee, due date, and an optional parent or milestone. New tasks start in Backlog. When work begins, move the task to In Progress and save. The application validates the transition and records the change in the task history.

## 01:30 · Collaborate on a task

Open a task to see its current stage, assignee, and version. Comments let the team coordinate in context. I will post a short update and show where files belong. This local recording uses the quick preview, so file upload needs the storage service from the full stack. The attachment API checks organization access before serving a file.

## 02:00 · Set up a workflow rule

A workflow rule can notify a task assignee when that task enters a particular stage. This example triggers when a task enters review. The database stores the task change and pending job together. In the full stack, the worker delivers that job to the inbox. Storage and queue services are outside this quick preview.

## 02:30 · Read delivery and audit data

The analytics page summarizes workload, overdue work, cycle time, and on-time delivery. Express reads the authorized organization's task data, and FastAPI computes the report. Audit history answers a different question: what changed, and when? Owners and auditors can open that history. The activity feed gives the workspace a simpler view of recent actions.

## 03:00 · Handle two editors safely

Here, Maya has a draft open on the current task version. A second editor saves first in a separate session. When Maya tries to save the older version, WorkSphere shows a conflict and keeps the draft visible. Reloading shows the committed version. The first editor's change, its audit entry, and the pending jobs commit together.

## 03:30 · Check access boundaries

Nina signs in as an auditor. She can open task details and review the audit log, with task editing controls unavailable. Next I switch to Alex, an owner in Haven Works. Alex sees Haven's board. The server checks membership before accessing records. A platform administrator manages organizations through a separate view.

## 04:00 · See what runs behind the board

Next.js renders the workspace. Express handles sign-in, authorization, and business writes. PostgreSQL is the source of truth. FastAPI calculates the analytics, while Redis and the job worker handle queued delivery in the full stack. Swagger describes the versioned service routes and their inputs. The repository also includes a Postman collection.

## 04:30 · What was verified

The local results include twelve Node tests, three Python tests, and six Chrome checks across desktop and mobile. In the native PostgreSQL race, one update committed and nineteen received a conflict. Dependency scans found no known issues in the tested versions. Docker provider checks, Firefox and Edge verification, and live deployment still need their target environments.
