# blog.faustinus.eu: Hugo renders blog/ (Markdown, math, code) into static files at build time;
# the same static server as the landing page delivers them. Build from the repository root
# (the blog mounts the landing page's fonts and icons from src/):
#   docker build -f blog/Dockerfile -t landing-blog .
FROM ghcr.io/gohugoio/hugo:v0.165.0 AS build
WORKDIR /project
COPY --chown=hugo:hugo src/fonts/ ./src/fonts/
COPY --chown=hugo:hugo src/favicon.ico src/favicon.svg src/apple-touch-icon.png ./src/
COPY --chown=hugo:hugo blog/ ./blog/
WORKDIR /project/blog
RUN hugo build --minify --panicOnWarning --cleanDestinationDir --destination /project/public \
 && sh scripts/check.sh /project/public /project/src/fonts

FROM lipanski/docker-static-website:2.6.0
COPY --from=build /project/public/ ./
COPY blog/httpd.conf ./
