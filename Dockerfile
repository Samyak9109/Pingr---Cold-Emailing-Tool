# Builds the client + server and serves both from one container on port 4001.
FROM node:20-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN npm install
COPY . .
RUN npm run build && npm prune --omit=dev
ENV NODE_ENV=production \
    PORT=4001 \
    DATABASE_PATH=/app/data/outreach.db \
    UPLOAD_DIR=/app/data/uploads \
    STATIC_DIR=/app/client/dist \
    ALLOWED_ORIGINS=http://localhost:4001
VOLUME ["/app/data"]
EXPOSE 4001
WORKDIR /app/server
CMD ["node", "dist/index.js"]
