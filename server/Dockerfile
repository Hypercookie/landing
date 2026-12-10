# Proxy for the "make a wish" restyle feature. Build from the repository root:
#   docker build -f server/Dockerfile -t landing-magic-proxy .
FROM node:22-alpine AS deps
WORKDIR /app
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev

FROM node:22-alpine
# The runtime needs only node. npm, corepack and yarn ship their own dependency trees
# (tar, cross-spawn, pacote, sigstore, ...) that image scanners flag; nothing here uses them.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx \
      /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-*
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/server/node_modules ./server/node_modules
COPY server/ ./server/
# The hard checks are shared with the browser.
COPY src/magic/guard.js ./src/magic/guard.js
RUN printf '{"type":"module"}\n' > package.json && rm -f server/dev.mjs
USER node
EXPOSE 8080 9464
HEALTHCHECK CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
CMD ["node", "server/magic-proxy.mjs"]
