#!/bin/sh
# Checks on the built blog (run by the Dockerfile and CI): $1 is the output folder.
set -eu
out="${1:?usage: check.sh <public dir> [landing src/fonts dir]}"
srcfonts="${2:-}"
fail=0

# 1. Nothing is loaded from another host (the Datenschutzerklärung promises it). Links (<a href>) may
#    point anywhere; src=, <link href> (except canonical/alternate), url() and @import must stay local.
ext=$(grep -rhoE '(src|srcset|poster|data)="(https?:)?//[^"]*"' "$out" --include='*.html' || true)
ext="$ext
$(grep -rhoE '<link [^>]*>' "$out" --include='*.html' | grep -vE 'rel="?(canonical|alternate)' | grep -oE 'href="(https?:)?//[^"]*"' || true)"
ext="$ext
$(grep -rhoE '(url\(|@import )["'"'"']?(https?:)?//[^)"'"'"' ]*' "$out" --include='*.css' --include='*.html' --include='*.svg' || true)"
if [ -n "$(printf %s "$ext" | tr -d "[:space:]")" ]; then
  echo "Third-party requests in the built blog:"; echo "$ext"; fail=1
fi

# 2. No JavaScript is shipped.
if grep -rlqE '<script' "$out" --include='*.html' || [ -n "$(find "$out" -name '*.js' -print -quit)" ]; then
  echo "The blog ships JavaScript; it is meant to have none."; fail=1
fi

# 3. KaTeX: the vendored stylesheet in static/katex must fit the HTML that Hugo's embedded KaTeX
#    writes. KaTeX 0.17+ renamed its classes (.base -> .katex-base); if Hugo moved on, update static/katex.
if grep -rqE 'class="(katex-base|katex-strut)' "$out" --include='*.html'; then
  echo "Hugo's KaTeX is newer than static/katex (0.16): vendor the matching katex.min.css and fonts."; fail=1
fi
if grep -rq 'class="katex' "$out" --include='*.html' && ! grep -rqE 'class="base"' "$out" --include='*.html'; then
  echo "Math was rendered without the KaTeX 0.16 classes static/katex expects."; fail=1
fi

# 4. The copy of Faustinus Rack in static/rack must be the landing page's current one, once it has it.
if [ -n "$srcfonts" ] && [ -f "$srcfonts/faustinus-rack.woff2" ] && ! cmp -s "$srcfonts/faustinus-rack.woff2" "$out/rack/faustinus-rack.woff2"; then
  echo "blog/static/rack/faustinus-rack.woff2 differs from src/fonts: copy the current font over."; fail=1
fi

[ "$fail" -eq 0 ] && echo "blog checks passed: $(find "$out" -name '*.html' | wc -l) pages, no third-party requests, no JavaScript"
exit "$fail"
