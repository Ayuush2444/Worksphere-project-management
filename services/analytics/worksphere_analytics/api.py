import hmac
import os
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Request, Security
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import Field

from .report import Task, summarize

app = FastAPI(title="WorkSphere Analytics", version="1.0.0", redoc_url=None)
bearer = HTTPBearer(auto_error=False)


def service_token() -> str:
    return os.getenv("ANALYTICS_TOKEN", "")


def verify(credentials: Annotated[HTTPAuthorizationCredentials | None, Security(bearer)]):
    expected = service_token()
    if len(expected) < 32:
        raise HTTPException(503, detail="Analytics is not configured")
    if credentials is None or not hmac.compare_digest(credentials.credentials.encode(), expected.encode()):
        raise HTTPException(401, detail="Authentication required", headers={"WWW-Authenticate": "Bearer"})


@app.middleware("http")
async def limit_report_request(request: Request, call_next):
    if request.url.path == "/v1/report" and request.method == "POST":
        declared = request.headers.get("content-length", "")
        if not declared.isascii() or not declared.isdecimal() or len(declared) > 8:
            return JSONResponse({"detail": "A valid Content-Length is required"}, status_code=411)
        if int(declared) > 5_000_000:
            return JSONResponse({"detail": "Report body exceeds the limit"}, status_code=413)
    return await call_next(request)


@app.exception_handler(RequestValidationError)
async def invalid_payload(_request: Request, _error: RequestValidationError):
    return JSONResponse({"detail": "Invalid analytics payload"}, status_code=422)


@app.get("/healthz")
def health():
    return {"status": "ok"}


@app.get("/readyz")
def ready():
    if len(service_token()) < 32:
        raise HTTPException(503, detail="Analytics is not configured")
    return {"status": "ready"}


@app.post("/v1/report", dependencies=[Depends(verify)], responses={401: {"description": "Unauthorized"}, 413: {"description": "Payload too large"}, 503: {"description": "Service unavailable"}})
def report(tasks: Annotated[list[Task], Field(max_length=10_000)]):
    return summarize(tasks)
