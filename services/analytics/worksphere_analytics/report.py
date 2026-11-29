import csv
import json
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable, Literal, TextIO
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, model_validator

Status = Literal["backlog", "active", "review", "done"]


class Task(BaseModel):
    model_config = ConfigDict(extra="forbid")
    project_id: UUID
    assignee_id: UUID | None = None
    status: Status
    due_at: AwareDatetime | None = None
    started_at: AwareDatetime | None = None
    completed_at: AwareDatetime | None = None

    @model_validator(mode="after")
    def validate_cycle(self):
        if self.started_at and self.completed_at and self.completed_at < self.started_at:
            raise ValueError("Completion precedes start")
        if self.status != "done" and self.completed_at:
            raise ValueError("An unfinished task cannot have a completion date")
        return self


def summarize(tasks: Iterable[Task], as_of: datetime | None = None, overdue_file: TextIO | None = None) -> dict:
    as_of = as_of or datetime.now(timezone.utc)
    status = dict.fromkeys(("backlog", "active", "review", "done"), 0)
    workload: Counter[str] = Counter()
    projects: dict[str, Counter[str]] = {}
    count = overdue = cycle_samples = on_time = deadline_samples = 0
    cycle_hours = 0.0
    writer = csv.writer(overdue_file) if overdue_file is not None else None
    if writer is not None:
        writer.writerow(["record", "project_id", "assignee_id", "status", "due_at"])
    for task in tasks:
        count += 1
        project_id = str(task.project_id)
        project = projects.setdefault(project_id, Counter(total=0, done=0, overdue=0))
        project["total"] += 1
        status[task.status] += 1
        if task.status == "done":
            project["done"] += 1
        else:
            workload[str(task.assignee_id) if task.assignee_id else "unassigned"] += 1
            if task.due_at and task.due_at < as_of:
                overdue += 1
                project["overdue"] += 1
                if writer is not None:
                    writer.writerow([count, project_id, task.assignee_id or "", task.status, task.due_at.isoformat()])
        if task.completed_at and task.started_at:
            cycle_hours += (task.completed_at - task.started_at).total_seconds() / 3600
            cycle_samples += 1
        if task.completed_at and task.due_at:
            deadline_samples += 1
            on_time += int(task.completed_at <= task.due_at)
    return {
        "total": count, "status": status, "overdue": overdue, "workload": dict(workload),
        "project_health": {key: dict(row) for key, row in projects.items()},
        "cycle_time_hours": round(cycle_hours / cycle_samples, 2) if cycle_samples else None,
        "on_time_percent": round(100 * on_time / deadline_samples, 2) if deadline_samples else None,
    }


def iter_export(handle: TextIO):
    for line_no, line in enumerate(iter(lambda: handle.readline(65_537), ""), 1):
        if len(line) > 65_536:
            raise ValueError(f"Record exceeds 65536 characters at line {line_no}")
        if not line.strip():
            continue
        try:
            yield Task.model_validate_json(line)
        except ValueError as exc:
            raise ValueError(f"Invalid record at line {line_no}") from exc


def main():
    import argparse
    import os
    import tempfile

    parser = argparse.ArgumentParser(description="Summarize a task activity JSONL export.")
    parser.add_argument("input", type=Path)
    parser.add_argument("report", type=Path)
    parser.add_argument("overdue", type=Path)
    args = parser.parse_args()
    if len({path.resolve() for path in (args.input, args.report, args.overdue)}) != 3:
        parser.error("Choose three distinct paths")
    staged = []
    try:
        with args.input.open(encoding="utf-8") as source:
            with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", newline="", dir=args.overdue.parent, delete=False) as overdue:
                staged.append(Path(overdue.name))
                result = summarize(iter_export(source), overdue_file=overdue)
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=args.report.parent, delete=False) as report:
            staged.append(Path(report.name))
            json.dump(result, report, indent=2)
            report.write("\n")
        os.replace(staged[1], args.report)
        os.replace(staged[0], args.overdue)
    except (ValueError, OSError) as error:
        parser.exit(2, f"{error}\n")
    finally:
        for item in staged:
            item.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
