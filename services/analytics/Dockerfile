FROM python:3.11-slim AS build
WORKDIR /build
COPY requirements.txt .
RUN python -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir --upgrade 'pip>=26.2' 'setuptools>=84.1' \
    && /opt/venv/bin/pip install --no-cache-dir -r requirements.txt

FROM python:3.11-slim
ENV PATH="/opt/venv/bin:$PATH" PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
RUN useradd --system --uid 10001 analytics
COPY --from=build /opt/venv /opt/venv
COPY --chown=analytics:analytics worksphere_analytics ./worksphere_analytics
USER analytics
EXPOSE 8000
CMD ["uvicorn","worksphere_analytics.api:app","--host","0.0.0.0","--port","8000","--no-access-log","--timeout-graceful-shutdown","10"]
