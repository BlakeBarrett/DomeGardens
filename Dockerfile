FROM node:22-alpine

WORKDIR /app

# Pinned deps first for layer caching.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server ./server
COPY shared ./shared
COPY client ./client
COPY public ./public
COPY seed ./seed

ENV NODE_ENV=production \
    PORT=8080 \
    DATA_DIR=/app/data

# Pre-create the data dir owned by the runtime user: Cloud Run mounts no
# volumes, and the non-root user cannot mkdir inside root-owned /app.
RUN mkdir -p /app/data && chown -R node:node /app

VOLUME ["/app/data"]
EXPOSE 8080

USER node
CMD ["node", "server/index.js"]