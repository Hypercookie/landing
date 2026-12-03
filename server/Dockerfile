# Proxy for the "make a wish" restyle feature. Build from the repository root:
#   docker build -f server/Dockerfile -t landing-magic-proxy .
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev && npm cache clean --force
COPY server/ ./server/
# The hard checks are shared with the browser.
COPY src/magic/guard.js ./src/magic/guard.js
RUN printf '{"type":"module"}\n' > package.json && rm -f server/dev.mjs
USER node
EXPOSE 8080 9464
HEALTHCHECK CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
CMD ["node", "server/magic-proxy.mjs"]
