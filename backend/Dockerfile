# Nordflix backend image. Targets:
#   runtime  the API (default)
#   seed     the API code + ffmpeg and a font, used by `docker compose run --rm seed`

# ---------------------------------------------------------------- build: compile TypeScript
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# ---------------------------------------------------------------- runtime: the API
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
USER node
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=3s --retries=10 \
  CMD wget -qO- http://127.0.0.1:4000/api/health >/dev/null || exit 1
CMD ["node", "dist/server.js"]

# ---------------------------------------------------------------- seed: runtime + ffmpeg for sample videos
FROM runtime AS seed
USER root
RUN apk add --no-cache ffmpeg font-dejavu
ENV FFMPEG_FONT_FILE=/usr/share/fonts/dejavu/DejaVuSans.ttf
USER node
CMD ["node", "dist/seed/index.js"]
