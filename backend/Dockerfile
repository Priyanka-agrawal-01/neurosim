# Build from the project root, because the backend also serves the frontend:
#   docker build -f backend/Dockerfile .
FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app/backend

COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev

COPY backend/server.js ./
COPY frontend /app/frontend

USER node
EXPOSE 3001
CMD ["node", "server.js"]
