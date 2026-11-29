import json
import sys
import time
import tracemalloc
from datetime import datetime, timezone
from uuid import UUID

from worksphere_analytics.report import Task, summarize


def run(count):
    item = Task(project_id=UUID(int=1), status="active", due_at="2025-01-03T00:00:00Z")
    tracemalloc.start()
    start = time.perf_counter()
    report = summarize((item for _ in range(count)), datetime(2026, 1, 1, tzinfo=timezone.utc))
    elapsed = time.perf_counter() - start
    _, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    assert report["total"] == report["overdue"] == count
    return {"records": count, "seconds": round(elapsed, 3), "peak_python_bytes": peak,
            "distinct_projects": 1, "distinct_assignees": 0, "overdue": report["overdue"]}


if __name__ == "__main__":
    print(json.dumps(run(int(sys.argv[1]) if len(sys.argv) > 1 else 100_000), indent=2))
