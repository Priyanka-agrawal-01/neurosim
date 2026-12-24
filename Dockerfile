# Runs the backend and the Python engine in one container, for hosts where you get a
# single service (see render.yaml). docker-compose.yml runs them separately instead.
FROM node:22-bookworm-slim AS backend
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev

FROM python:3.11-slim-bookworm
ENV NODE_ENV=production PYTHONUNBUFFERED=1 OPENBLAS_NUM_THREADS=1
WORKDIR /app

COPY python-engine/requirements.txt python-engine/
RUN pip install --no-cache-dir -r python-engine/requirements.txt

COPY --from=backend /usr/local/bin/node /usr/local/bin/node
COPY --from=backend /app/backend/node_modules backend/node_modules
COPY backend/server.js backend/
COPY python-engine/app.py python-engine/
COPY frontend frontend
COPY docker/start.sh docker/

USER nobody
EXPOSE 3001
CMD ["bash", "docker/start.sh"]
