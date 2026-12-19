# Lepus Posta — single image for the web app and the background worker.
# 1) build the React frontend
FROM node:22-alpine AS frontend
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# 2) Python backend (FastAPI) + the built frontend
FROM python:3.14-slim
COPY --from=ghcr.io/astral-sh/uv:0.9 /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never UV_PROJECT_ENVIRONMENT=/opt/venv
WORKDIR /app/backend
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY backend/ ./
RUN uv sync --frozen --no-dev
COPY --from=frontend /src/frontend/dist /app/frontend/dist
RUN useradd --system --uid 10001 --home-dir /data lepusposta && mkdir -p /data && chown lepusposta /data
USER lepusposta
ENV PATH=/opt/venv/bin:$PATH \
    LEPUSPOSTA_VERI=/data \
    LEPUSPOSTA_FRONTEND=/app/frontend/dist \
    PYTHONUNBUFFERED=1
EXPOSE 8055
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD python -c "import urllib.request;urllib.request.urlopen('http://127.0.0.1:8055/api/durum',timeout=4)"
CMD ["uvicorn", "lepusposta.ana:app", "--host", "0.0.0.0", "--port", "8055", "--workers", "2", "--proxy-headers", "--forwarded-allow-ips=*", "--no-server-header"]
