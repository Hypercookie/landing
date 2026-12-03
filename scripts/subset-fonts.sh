#!/bin/sh
# One-off: shrinks the self-hosted fonts (already applied to src/fonts/, keep for new font files).
# Same characters as each file's unicode-range in styles.css, same weight axis; drops the OpenType
# features the page never uses (programming ligatures, fractions, numeric variants, alternates)
# and hinting. Needs fonttools + brotli: pip install fonttools brotli
set -e
cd "$(dirname "$0")/../src/fonts"
LATIN="U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD"
EXT="U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF"
for f in inter jetbrains-mono; do
  for r in latin latin-ext; do
    file="$f-$r-wght-normal.woff2"
    [ "$r" = latin ] && u="$LATIN" || u="$EXT"
    pyftsubset "$file" --unicodes="$u" --layout-features='kern,ccmp,locl,mark,mkmk' --no-hinting --flavor=woff2 --output-file="$file.tmp"
    mv "$file.tmp" "$file"
  done
done
ls -l *.woff2
