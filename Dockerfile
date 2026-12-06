# 1) Web arayüzü
FROM node:22-alpine AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

# 2) API ve arama motoru
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /app
# rasterio tekerleği GDAL'ı içinde taşır ama libexpat'ı sistemden bekler; slim imajda yoktur
RUN apt-get update \
 && apt-get install -y --no-install-recommends libexpat1 libstdc++6 zlib1g \
 && rm -rf /var/lib/apt/lists/*
COPY requirements.txt ./
RUN pip install -r requirements.txt
COPY izsurer ./izsurer
COPY areas.json pyproject.toml ./
COPY --from=web /web/dist ./web/dist
EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=3s --retries=12 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health')"
CMD ["python", "-m", "izsurer", "serve", "--host", "0.0.0.0", "--port", "8000"]
