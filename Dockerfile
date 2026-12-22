# syntax=docker/dockerfile:1
# The delivered site is src/ minified into dist/ (scripts/build.mjs, which also enforces the size budget).
FROM node:25-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY scripts/ ./scripts/
COPY src/ ./src/
# The postal address of the legal pages comes from the LEGAL_ADDRESS secret, never from the repository
# (see scripts/build.mjs). The published image sets REQUIRE_LEGAL_ADDRESS=1, so it can't ship without it.
ARG REQUIRE_LEGAL_ADDRESS=0
RUN --mount=type=secret,id=legal_address \
    LEGAL_ADDRESS_FILE=/run/secrets/legal_address REQUIRE_LEGAL_ADDRESS=$REQUIRE_LEGAL_ADDRESS node scripts/build.mjs

FROM lipanski/docker-static-website:2.6.0
COPY --from=build /app/dist/ ./
# MIME types for sitemap.xml, the web manifest and the fonts (busybox only knows a few)
COPY httpd.conf ./
