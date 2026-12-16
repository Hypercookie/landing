# The delivered site is src/ minified into dist/ (scripts/build.mjs, which also enforces the size budget).
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY scripts/ ./scripts/
COPY src/ ./src/
RUN node scripts/build.mjs

FROM lipanski/docker-static-website:2.6.0
COPY --from=build /app/dist/ ./
# MIME types for sitemap.xml, the web manifest and the fonts (busybox only knows a few)
COPY httpd.conf ./
