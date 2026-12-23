#!/usr/bin/env bash
# Draws the app icon files in assets/ from one shape: a leader and two riders in formation.
# Needs Google Chrome. Run: bash scripts/art/make-icons.sh
set -euo pipefail
OUT="$(cd "$(dirname "$0")/../../assets" && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# One rider: a navigation arrowhead, centred on 0,0.
arrow() { echo "<path transform='translate($1 $2) scale($3)' fill='$4' stroke='$4' stroke-width='14' stroke-linejoin='round' d='M0-100 78 86 0 46-78 86z'/>"; }
# formation <scale> <leader colour> <others colour>
formation() { echo "<g transform='translate(512 512) scale($1)'>$(arrow 0 -150 1.75 "$2")$(arrow -205 185 1.15 "$3")$(arrow 205 185 1.15 "$3")</g>"; }

draw() { # draw <file> <size> <svg content>
  echo "<body style='margin:0;overflow:hidden'><svg width='$2' height='$2' viewBox='0 0 1024 1024' style='display:block'>$3</svg>" >"$TMP/a.html"
  google-chrome --headless=new --disable-gpu --hide-scrollbars --default-background-color=00000000 \
    --user-data-dir="$TMP/p" --window-size="$2,$2" --screenshot="$OUT/$1" "file://$TMP/a.html" >/dev/null 2>&1
}
GREEN="<rect width='1024' height='1024' fill='#0c3b2e'/>"
draw icon.png 1024 "$GREEN$(formation 1 '#ffc933' '#ffffff')"
draw android-icon-background.png 512 "$GREEN"
draw android-icon-foreground.png 512 "$(formation 0.62 '#ffc933' '#ffffff')"
draw android-icon-monochrome.png 432 "$(formation 0.62 '#ffffff' '#ffffff')"
draw splash-icon.png 1024 "$(formation 0.9 '#ffc933' '#ffffff')"
draw favicon.png 48 "$GREEN$(formation 1 '#ffc933' '#ffffff')"
echo "Icons written to $OUT"
