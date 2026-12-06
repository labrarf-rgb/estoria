#!/usr/bin/env bash
#
# Regenerate the app icons in public/ from the masters in art/.
#
#   art/icon-r13-6L.svg   the mark for light mode: paper nib, Estoria green pin,
#                         dark tile
#   art/icon-r13-6D.svg   the mark for dark mode: ink nib, dark-theme green pin,
#                         light tile
#   art/icon.svg          2c-v3, the folded-corner sheet on an ink tile, the
#                         previous Dock icon
#
# The in-app mark (BrandMark / AppIcon) is drawn inline in React and swaps with
# the app's theme; it does not come from here.
#
# **The Dock pick is one line** (DOCK below). The Dock, install prompt, launcher
# and home screen take a single image, with no light/dark variant, so one
# master feeds the PNGs and the manifest, and the script sets the manifest's
# `?v=` tag and its splash `background_color` (the master's tile) to match
# (see "New artwork needs a new ?v=" below). The Android launcher icon is drawn
# from the same master by a separate step.
#
# The masters live in art/ rather than public/ because everything in public/ is
# copied verbatim into the build, and the full 108 artboard is not something any
# page asks for.
#
# **One artboard, cropped per use.** A master is a 108-unit Android adaptive
# layer: the visible icon is the centre 72 units, and the mark sits inside the
# 66-unit safe circle. Each output is a master with its viewBox cropped (and the
# tile's corners rounded where nothing else will round them), rendered at 4x and
# scaled down:
#
#   favicon.svg                both r13-6 marks, 70-unit crop, rounded tile,
#                              swapped by a prefers-color-scheme rule inside the
#                              SVG: the dark tile on a light tab strip, the
#                              light tile on a dark one
#   favicon-32                 the Dock master, its own favicon crop: the PNG
#                              fallback for browsers without SVG favicons
#   icon-512 / icon-192        72-unit crop (the visible icon), rounded tile
#   apple-touch-icon (180)     72-unit crop, square: iOS rounds it itself, and
#                              puts black behind any transparency
#   icon-maskable-512          84-unit crop, square, full bleed: the platform
#                              crops to its own shape, and the guaranteed-visible
#                              region is the centre 80% circle (radius 205 of
#                              512). A mark inside the 33-unit safe radius lands
#                              at ~201px at most, inside 205
#
# **The tile stays in the favicon.** A bare mark vanishes into a tab strip of
# its own colour at 16-32px.
#
# **New artwork needs a new ?v= in public/manifest.webmanifest.** Since Chrome
# 144 an installed app re-downloads its icons only when a manifest icon URL
# changes; new pixels at the same URL never reach the dock or launcher. The
# file names stay put and the manifest's icon srcs carry the Dock pick's TAG
# (`icon-192.png?v=r13d`), which this script writes.
#
# The PNGs are committed, so this never runs during a build or a deploy. Run it
# by hand when the artwork changes, then commit what it writes.
#
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PUBLIC="$ROOT/public"
ART="$ROOT/art"

# Ray's Dock pick, the one line to change: r13-6D (picked 2026-12-06: the light
# tile, for his dark Dock), r13-6L, or the previous 2c-v3.
DOCK="r13-6D"

# SRC: the master. TAG: the manifest's ?v=. FAV: favicon-32's crop (x y size
# radius), sized to that master's mark: the nib is taller than the sheet.
case "$DOCK" in
  2c-v3)  SRC="$ART/icon.svg";         TAG="2c3";   FAV="22 22 64 14" ;;
  r13-6L) SRC="$ART/icon-r13-6L.svg";  TAG="r13l";  FAV="19 20.5 70 16" ;;
  r13-6D) SRC="$ART/icon-r13-6D.svg";  TAG="r13d";  FAV="19 20.5 70 16" ;;
  *) echo "✗ Unknown DOCK=$DOCK"; exit 1 ;;
esac
FAV_LIGHT="$ART/icon-r13-6L.svg" # favicon.svg in a light browser
FAV_DARK="$ART/icon-r13-6D.svg"  # favicon.svg in a dark browser
MANIFEST="$PUBLIC/manifest.webmanifest"

command -v magick >/dev/null || { echo "✗ ImageMagick (magick) not found — brew install imagemagick"; exit 1; }

# The crops below edit these two strings; if a master is redrawn and they
# change, stop rather than quietly render the wrong thing.
SVG_TAG='viewBox="0 0 108 108" width="108" height="108"'
TILE_TAG='<rect id="tile" width="108" height="108"'
for f in "$SRC" "$FAV_LIGHT" "$FAV_DARK"; do
  [ -f "$f" ] || { echo "✗ Missing $f"; exit 1; }
  grep -qF "$SVG_TAG" "$f" && grep -qF "$TILE_TAG" "$f" \
    || { echo "✗ $f no longer has the 108 artboard and #tile rect this script crops"; exit 1; }
done
# The opaque icons are flattened onto the Dock master's own tile colour.
TILE="$(sed -n 's/.*<rect id="tile"[^>]*fill="\(#[0-9a-fA-F]\{6\}\)".*/\1/p' "$SRC" | head -1)"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# crop MASTER X Y SIZE RADIUS > svg
# The master with its viewBox set to SIZE units from (X, Y), the tile moved to
# fill exactly that square with corner radius RADIUS (0 = square), and the
# comment dropped.
crop() {
  local f="$1" x="$2" y="$3" s="$4" r="$5"
  sed -e '/<!--/,/-->/d' \
      -e "s|$SVG_TAG|viewBox=\"$x $y $s $s\" width=\"$s\" height=\"$s\"|" \
      -e "s|$TILE_TAG|<rect id=\"tile\" x=\"$x\" y=\"$y\" width=\"$s\" height=\"$s\" rx=\"$r\"|" \
      "$f"
}

# inner < svg: just the drawing inside a cropped master's <svg>, ids dropped
# (two masters share one document in favicon.svg).
inner() {
  sed -n '/<svg /,/<\/svg>/p' | sed -e '1d' -e '$d' -e 's/ id="[^"]*"//g'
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

echo "→ favicon.svg (r13-6L in light browsers, r13-6D in dark ones)"
{
  echo '<svg xmlns="http://www.w3.org/2000/svg" viewBox="19 20.5 70 70" width="70" height="70">'
  echo '  <style>.d{display:none}@media (prefers-color-scheme:dark){.l{display:none}.d{display:inline}}</style>'
  echo '  <g class="l">'
  crop "$FAV_LIGHT" 19 20.5 70 16 | inner
  echo '  </g>'
  echo '  <g class="d">'
  crop "$FAV_DARK" 19 20.5 70 16 | inner
  echo '  </g>'
  echo '</svg>'
} > "$PUBLIC/favicon.svg"

echo "→ Dock pick: $DOCK ($(basename "$SRC")), manifest tag ?v=$TAG"

# shellcheck disable=SC2086 # FAV is four words on purpose
crop "$SRC" $FAV > "$TMP/fav.svg"
render "$TMP/fav.svg" 32 "$PUBLIC/favicon-32.png"

crop "$SRC" 18 18 72 16 > "$TMP/any.svg"
for size in 512 192; do
  render "$TMP/any.svg" "$size" "$PUBLIC/icon-${size}.png"
done

crop "$SRC" 18 18 72 0 > "$TMP/apple.svg"
render "$TMP/apple.svg" 180 "$PUBLIC/apple-touch-icon.png" opaque

crop "$SRC" 12 12 84 0 > "$TMP/maskable.svg"
render "$TMP/maskable.svg" 512 "$PUBLIC/icon-maskable-512.png" opaque

# The manifest's three icon srcs carry the Dock pick's tag, and the splash
# background is its tile; a no-op when both already match. theme_color is left
# alone: index.html sets the title bar per scheme.
sed -i '' -E "s/(\"src\": \"[^\"?]+\.png)(\?v=[^\"]*)?\"/\1?v=$TAG\"/" "$MANIFEST"
sed -i '' -E "s/(\"background_color\": \")#[0-9a-fA-F]{6}\"/\1$TILE\"/" "$MANIFEST"
grep -c "?v=$TAG\"" "$MANIFEST" | grep -qx 3 \
  || { echo "✗ Expected three ?v=$TAG icons in $MANIFEST"; exit 1; }

echo "→ Written:"
cd "$PUBLIC" && magick identify icon-512.png icon-192.png favicon-32.png \
  icon-maskable-512.png apple-touch-icon.png | sed 's/^/   /'
echo "   favicon.svg"
echo "   manifest.webmanifest (?v=$TAG, background_color $TILE)"
