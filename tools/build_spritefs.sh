#!/usr/bin/env bash
# Build a LittleFS image of the TamaPoke sprite pack for the 1.75C
# (boards/175c/partitions.csv "storage" partition, 0x1C40000 bytes at 0x310000).
#
# Milestone 1 scope (see PORTING-175C.md): Kanto normal sprites + the full
# 1,025-species thumbs.bin only (~21.9 MB raw in a 28.25 MiB partition).
# Missing shiny files fall back to the normal sprite in firmware; cries.pak
# (9.3 MiB) does NOT fit alongside Kanto normal and is left out (the Game Boy
# procedural cries in cry_gb.h remain); other regions are NEEDS PACK by design.
#
# Source: the committed web/sprites-kanto.pak bundle, unpacked with
#   python3 tools/unpack_bundle.py kanto
# which writes tools/sdcard/mons/{p001..p151,ps001..ps151, thumbs.bin}.
# Only the normal pNNN.bin files and thumbs.bin are staged here.
#
# Usage:
#   tools/build_spritefs.sh                       # -> ../../out/storage.littlefs.bin
#   tools/build_spritefs.sh OUT.bin
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="${ROOT}/tools/sdcard/mons"
STAGING="${ROOT}/tools/build/spritefs_staging"
OUT="${1:-${ROOT}/../out/storage.littlefs.bin}"
# Must match the "storage" partition size in boards/175c/partitions.csv
IMG_SIZE=$((0x1C40000))
BLOCK=4096
PAGE=256

MKLITTLEFS="${MKLITTLEFS:-}"
if [[ -z "${MKLITTLEFS}" ]]; then
  # Prefer the binary that ships with the Arduino ESP32 core
  for c in \
    "${HOME}/.arduino15/packages/esp32/tools/mklittlefs/"*/mklittlefs \
    "$(command -v mklittlefs || true)"; do
    if [[ -x "$c" ]]; then MKLITTLEFS="$c"; break; fi
  done
fi
if [[ -z "${MKLITTLEFS}" || ! -x "${MKLITTLEFS}" ]]; then
  echo "mklittlefs not found. Install the Arduino ESP32 core or set MKLITTLEFS=" >&2
  exit 1
fi

if [[ ! -d "$SRC" ]]; then
  echo "Sprite pack not found at $SRC" >&2
  echo "Generate it with: python3 tools/unpack_bundle.py kanto" >&2
  exit 1
fi

rm -rf "$STAGING"
mkdir -p "$STAGING/mons" "$(dirname "$OUT")"

# Normal forms + gallery thumbs only (see PORTING-175C.md for the trade-off).
# Shiny files (psNNN.bin) are deliberately NOT copied: they fall back to the
# normal sprite in firmware, and the 19.8 MiB they would add does not fit.
copied=0
missing=0
for n in $(seq 1 151); do
  f=$(printf "p%03d.bin" "$n")
  if [[ -f "$SRC/$f" ]]; then
    cp -f "$SRC/$f" "$STAGING/mons/$f"
    copied=$((copied + 1))
  else
    echo "missing $f" >&2
    missing=$((missing + 1))
  fi
done
if [[ -f "$SRC/thumbs.bin" ]]; then
  cp -f "$SRC/thumbs.bin" "$STAGING/mons/thumbs.bin"
else
  echo "warning: thumbs.bin missing (gallery will have no thumbnails)" >&2
fi

bytes=$(du -sb "$STAGING" | awk '{print $1}')
echo "Staging ${copied} sprites + thumbs, ${bytes} bytes raw (limit ${IMG_SIZE})"
if (( bytes >= IMG_SIZE )); then
  echo "Pack is larger than the LittleFS partition" >&2
  exit 1
fi
if (( missing > 0 )); then
  echo "Refusing to build an incomplete image ($missing missing)" >&2
  exit 1
fi

# -c creates the image from the staging dir; -s is the partition size.
"${MKLITTLEFS}" -c "$STAGING" -b "$BLOCK" -p "$PAGE" -s "$IMG_SIZE" "$OUT"
ls -l "$OUT"
echo "Wrote $OUT"
echo "Flash at 0x310000, e.g.: tools/flash_175c.sh --port COM7 --fs-only"
