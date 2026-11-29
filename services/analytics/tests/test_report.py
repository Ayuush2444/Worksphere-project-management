from datetime import datetime, timezone
from io import StringIO
from uuid import UUID

import pytest
from httpx import ASGITransport, AsyncClient

from worksphere_analytics.api import app
from worksphere_analytics.report import Task, iter_export, summarize

PROJECT = UUID(int=1)
KEY = "test-analytics-key-1234567890123456789"
AUTH = {"Authorization": f"Bearer {KEY}"}


def test_streaming_and_overdue_csv():
    output = StringIO()
    date = datetime(2025, 1, 1, tzinfo=timezone.utc)
    tasks = (Task(project_id=PROJECT, status="active", due_at="2024-01-01T00:00:00Z") for _ in range(30000))
    report = summarize(tasks, date, output)
    assert report["overdue"] == report["total"] == 30000
    assert report["workload"] == {"unassigned": 30000}
    assert sum(1 for _ in StringIO(output.getvalue())) == 30001


def test_cycle_delivery_and_bad_rows():
    task = Task(project_id=PROJECT, status="done", started_at="2025-01-01T00:00:00Z",
                completed_at="2025-01-02T00:00:00Z", due_at="2025-01-03T00:00:00Z")
    report = summarize(iter_export(StringIO(task.model_dump_json())))
    assert report["cycle_time_hours"] == 24
    assert report["on_time_percent"] == 100
    with pytest.raises(ValueError, match="line 2"):
        list(iter_export(StringIO(task.model_dump_json() + "\n{}")))


@pytest.mark.anyio
@pytest.mark.parametrize("anyio_backend", ["asyncio"])
async def test_authenticated_service_and_limits(monkeypatch, anyio_backend):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://analytics") as client:
        await verify_api(client, monkeypatch)


async def verify_api(client, monkeypatch):
    monkeypatch.delenv("ANALYTICS_TOKEN", raising=False)
    assert (await client.get("/readyz")).status_code == 503
    monkeypatch.setenv("ANALYTICS_TOKEN", KEY)
    assert (await client.get("/readyz")).status_code == 200
    assert (await client.post("/v1/report", json=[])).status_code == 401
    assert (await client.post("/v1/report", json=[], headers=AUTH)).json()["total"] == 0
    assert (await client.post("/v1/report", json=[{"password_hash": "private"}], headers=AUTH)).json() == {"detail": "Invalid analytics payload"}
    assert (await client.post("/v1/report", json=[{"project_id": str(PROJECT), "status": "done"}]*10001, headers=AUTH)).status_code == 422
    assert (await client.post("/v1/report", content=b"a"*5_000_001, headers=AUTH)).status_code == 413
