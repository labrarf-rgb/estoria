#!/usr/bin/env bash
#
# Regenerate the app icons in public/ from the master, art/icon.svg (Option
# 2c-v3, Ink tile: a cream sheet of paper with a folded corner, text lines and
# the green dot as the full stop, on an ink tile). The Android launcher icon is drawn from
# the same file, so the two apps match.
#
# The master lives in art/ rather than public/ because everything in public/ is
# copied verbatim into the build, and the full 108 artboard is not something any
# page asks for.
#
# **One artboard, cropped per use.** The master is a 108-unit Android adaptive
# layer: the visible icon is the centre 72 units, and the mark sits inside a
# circle of radius ~32.5 around the centre. Each output is the master with its
# viewBox cropped (and the tile's corners rounded where nothing else will round
# them), rendered at 4x and scaled down:
#
#   favicon.svg / favicon-32   64-unit crop, rounded tile: tabs are tiny, so
#                              the sheet fills more of the frame
#   icon-512 / icon-192        72-unit crop (the visible icon), rounded tile
#   apple-touch-icon (180)     72-unit crop, square: iOS rounds it itself, and
#                              puts black behind any transparency
#   icon-maskable-512          84-unit crop, square, full bleed: the platform
#                              crops to its own shape, and the guaranteed-visible
#                              region is the centre 80% circle (radius 205 of
#                              512). The mark's radius of ~32.5 units lands at
#                              ~198px, inside 205
#   icon-mark.svg              the sheet alone, no tile, for AppIcon inside the
#                              app, where the welcome circle is the surround
#
# **The tile stays in the favicon.** The sheet is near-white; on a transparent
# ground at 16-32px it vanishes into a light tab strip.
#
# **New artwork needs a new ?v= in public/manifest.webmanifest.** Since Chrome
# 144 an installed app re-downloads its icons only when a manifest icon URL
# changes; new pixels at the same URL never reach the dock or launcher. The
# file names stay put and the manifest's icon srcs carry the artwork's name
# (`icon-192.png?v=2c3`): change that tag on all three whenever this runs for a
# new drawing.
#
# The PNGs are committed, so this never runs during a build or a deploy. Run it
# by hand when the artwork changes, then commit what it writes.
#
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PUBLIC="$ROOT/public"
SRC="$ROOT/art/icon.svg"
TILE="#2b2620" # the master's tile; also the manifest's background (splash) colour

command -v magick >/dev/null || { echo "✗ ImageMagick (magick) not found — brew install imagemagick"; exit 1; }
[ -f "$SRC" ] || { echo "✗ Missing $SRC"; exit 1; }

# The crops below edit these two strings; if the master is redrawn and they
# change, stop rather than quietly render the wrong thing.
SVG_TAG='viewBox="0 0 108 108" width="108" height="108"'
TILE_TAG='<rect id="tile" width="108" height="108"'
grep -qF "$SVG_TAG" "$SRC" && grep -qF "$TILE_TAG" "$SRC" \
  || { echo "✗ $SRC no longer has the 108 artboard and #tile rect this script crops"; exit 1; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# crop ORIGIN SIZE RADIUS [notile] > svg
# The master with its viewBox set to SIZE units from ORIGIN on both axes, the
# tile moved to fill exactly that square with corner radius RADIUS (0 = square),
# and the comment dropped. "notile" removes the tile altogether.
crop() {
  local o="$1" s="$2" r="$3" mode="${4:-}"
  sed -e '/<!--/,/-->/d' \
      -e "s|$SVG_TAG|viewBox=\"$o $o $s $s\" width=\"$s\" height=\"$s\"|" \
      -e "s|$TILE_TAG|<rect id=\"tile\" x=\"$o\" y=\"$o\" width=\"$s\" height=\"$s\" rx=\"$r\"|" \
      "$SRC" | if [ "$mode" = notile ]; then sed '/<rect id="tile"/d'; else cat; fi
}

# render SVG PX OUT [opaque]
# ImageMagick's built-in SVG renderer is soft unless it rasterises above the
# target size, so -density (which must come before the input) is set for a 4x
# render, then scaled down. 8-bit PNG (RGBA, or RGB when opaque), no timestamps,
# so an unchanged icon regenerates byte for byte.
render() {
  local svg="$1" px="$2" out="$3" opaque="${4:-}"
  local units density
  units="$(sed -n 's/.*viewBox="[^ ]* [^ ]* \([0-9.]*\) .*/\1/p' "$svg" | head -1)"
  density="$(awk -v px="$px" -v u="$units" 'BEGIN { printf "%d", 72 * px * 4 / u + 1 }')"
  local flat=() fmt=PNG32
  [ "$opaque" = opaque ] && flat=(-background "$TILE" -alpha remove -alpha off) && fmt=PNG24
  magick -background none -density "$density" "$svg" -resize "${px}x${px}" \
    ${flat[@]+"${flat[@]}"} -depth 8 -define png:exclude-chunks=date,time,tIME "$fmt:$out"
}

echo "→ Tab icons (64-unit crop, rounded)"
crop 22 64 14 > "$PUBLIC/favicon.svg"
render "$PUBLIC/favicon.svg" 32 "$PUBLIC/favicon-32.png"

echo "→ App icons (72-unit crop, rounded)"
crop 18 72 16 > "$TMP/any.svg"
for size in 512 192; do
  render "$TMP/any.svg" "$size" "$PUBLIC/icon-${size}.png"
done

echo "→ Apple touch icon (72-unit crop, square, opaque)"
crop 18 72 0 > "$TMP/apple.svg"
render "$TMP/apple.svg" 180 "$PUBLIC/apple-touch-icon.png" opaque

echo "→ Maskable icon (84-unit crop, full bleed, opaque)"
crop 12 84 0 > "$TMP/maskable.svg"
render "$TMP/maskable.svg" 512 "$PUBLIC/icon-maskable-512.png" opaque

echo "→ In-app mark (the sheet alone)"
crop 25 58 0 notile > "$PUBLIC/icon-mark.svg"

echo "→ Written:"
cd "$PUBLIC" && magick identify icon-512.png icon-192.png favicon-32.png \
  icon-maskable-512.png apple-touch-icon.png | sed 's/^/   /'
ls -1 favicon.svg icon-mark.svg | sed 's/^/   /'
