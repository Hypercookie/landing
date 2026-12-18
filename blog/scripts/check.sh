#!/bin/sh
# Checks on the built blog (run by the Dockerfile and CI): $1 is the output folder.
set -eu
out="${1:?usage: check.sh <public dir>}"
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
#    writes. KaTeX renames its layout classes between versions (0.16 .base, 0.18 .katex-base): every
#    one the HTML uses must be styled. If Hugo moved on, vendor the matching static/katex.
css="$out/katex/katex.min.css"
for c in $(grep -rhoE 'class="(katex-)?(base|strut)"' "$out" --include='*.html' | sed -E 's/class="([^"]*)"/\1/' | sort -u); do
  grep -qE "\.$c[{,:. ]" "$css" || {
    echo "Math uses class $c, which static/katex does not style: vendor the KaTeX that Hugo embeds."; fail=1; }
done

# 4. Every local file the CSS points at exists (fonts are mounted from ../src/fonts).
for u in $(grep -rhoE 'url\("?/[^")]+' "$out" --include='*.css' | sed -E 's/^url\("?//' | sort -u); do
  [ -f "$out$u" ] || { echo "Missing file referenced by CSS: $u"; fail=1; }
done

[ "$fail" -eq 0 ] && echo "blog checks passed: $(find "$out" -name '*.html' | wc -l) pages, no third-party requests, no JavaScript"
exit "$fail"
