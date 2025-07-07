#!/usr/bin/env bash
#
# merge_m4b_multiple.sh
#
# Merge N M4B files (audio + chapters) into a single M4B, preserving and
# re‐offsetting all chapter timestamps so they play back in sequence.
#
# Usage:
#   ./merge_m4b_multiple.sh part1.m4b part2.m4b part3.m4b … final_output.m4b
#
# (As long as you pass at least two inputs and then one output, this will work.)

set -e

# -----------------------
#  0.  Basic argument check
# -----------------------
if [ "$#" -lt 3 ]; then
  echo "Usage: $0 <input1.m4b> <input2.m4b> [<input3.m4b> …] <output.m4b>"
  exit 1
fi

# The output is the last argument
OUT="${@: -1}" # e.g. final_output.ext
# All the others are inputs:
INPUTS=("${@:1:$#-1}") # array of input .m4b files, in order

codec=$(ffprobe -v error \
  -select_streams a:0 \
  -show_entries stream=codec_name \
  -of default=noprint_wrappers=1:nokey=1 \
  "${INPUTS[0]}")

if [[ $codec == aac ]]; then
  container=mp4 # .m4b uses the “ipod” muxer
  audio_copy_args=(-c copy)
  metadata_map_args=(-map_metadata 1 -c copy)
  OUT_EXT=".m4b"
elif [[ $codec == opus ]]; then
  container=matroska # .mka uses the Matroska muxer
  audio_copy_args=(-c copy)
  metadata_map_args=(-map_metadata 1 -c copy -f matroska)
  OUT_EXT=".mka"
fi

FINAL_OUT="${OUT%.*}$OUT_EXT"
# -----------------------
#  1.  Prepare a temporary concat list for ffmpeg
# -----------------------
LISTFILE="$(mktemp --suffix=.txt)"
TMP_AUDIO="$(mktemp --suffix="$OUT_EXT")" # holds the raw concatenated audio
META_DIR="$(mktemp -d)"                   # temp dir for per-input metadata
META_COMBINED="$(mktemp --suffix=.txt)"   # final merged metadata

# Build the ffmpeg “concat” list:
for f in "${INPUTS[@]}"; do
  abs=$(realpath "$f")
  echo "file '$abs'" >>"$LISTFILE"
done

echo ">>> Trying lossless concat copy as ${codec^^} into the right container…"
if ffmpeg -nostdin -y \
  -f concat -safe 0 -i "$LISTFILE" \
  -map 0:a \
  -f "$container" \
  "${audio_copy_args[@]}" \
  "$TMP_AUDIO"; then
  echo ">>> Copy succeeded (no transcoding needed)."
else
  echo ">>> Copy failed (likely Opus in MP4). Falling back to transcode…"
  ffmpeg -nostdin -y \
    -f concat -safe 0 -i "$LISTFILE" \
    -map 0:a \
    -c:a libopus -b:a 32k \
    -ac 1 \
    -ar 48000 \
    -movflags +faststart \
    -vn \
    -f mp4 \
    "$TMP_AUDIO"
fi

# -----------------------
#  2.  Extract ffmetadata from each input
# -----------------------
echo ">>> Extracting ffmetadata from each input…"
i=0

set +e
for f in "${INPUTS[@]}"; do
  metafile="$META_DIR/meta_part_$((i + 1)).txt"
  echo "    → Dumping metadata for: $f"
  ffmpeg -nostdin -loglevel error -i "$f" -f ffmetadata "$metafile" -y || true
  echo "    → Wrote metadata to: $metafile"
  ((i++))
done

set -e

# -----------------------
#  3.  Parse the FIRST file’s metadata:
#      • Grab its GLOBAL tags (everything up to the first [CHAPTER])
#      • Grab all its [CHAPTER] blocks, track TIMEBASE and the max END for offset
# -----------------------
FIRST_META="$META_DIR/meta_part_1.txt"
GLOBAL=""
CHAPS_FIRST=""
TIMEBASE_BASE=""
MAX_END=0

STATE="GLOBAL"
while IFS= read -r line; do
  if [[ "$line" =~ ^\[CHAPTER\] ]]; then
    STATE="CHAP_OK"
    CHAPS_FIRST+="$line"$'\n'
    continue
  fi

  if [ "$STATE" = "GLOBAL" ]; then
    # still in “global” portion
    GLOBAL+="$line"$'\n'
  else
    # inside a [CHAPTER] block
    CHAPS_FIRST+="$line"$'\n'

    if [[ "$line" =~ ^TIMEBASE=(.*)$ ]]; then
      if [ -z "$TIMEBASE_BASE" ]; then
        TIMEBASE_BASE="${BASH_REMATCH[1]}" # e.g. “1/44100”
      fi
    fi

    if [[ "$line" =~ ^END=([0-9]+)$ ]]; then
      end_val="${BASH_REMATCH[1]}"
      if ((end_val > MAX_END)); then
        MAX_END=$end_val
      fi
    fi
  fi
done <"$FIRST_META"

# If for some reason the first file had no chapters, pick a sane default
if [ -z "$TIMEBASE_BASE" ]; then
  TIMEBASE_BASE="1/44100"
fi

echo ">>> Base TIMEBASE = $TIMEBASE_BASE"
echo ">>> Last chapter END in first input = $MAX_END"

# -----------------------
#  4.  Now iterate over each “subsequent” metadata file (2..N),
#      re‐offsetting its [CHAPTER] START/END by the cumulative MAX_END so far,
#      and unifying it to the same TIMEBASE_BASE.
#      We accumulate all shifted chapters into CHAPS_OTHERS.
# -----------------------
parse_den() {
  # Given a “1/44100”-style string, spit back “44100”
  echo "$1" | cut -d'/' -f2
}

CUMULATIVE_OFFSET="$MAX_END" # next file’s chapters will be shifted by this in “base domain”
CHAPS_OTHERS=""

# denom of the base (first) TIMEBASE, e.g. “44100”
den_base=$(parse_den "$TIMEBASE_BASE")

for idx in "${!INPUTS[@]}"; do
  if [ "$idx" -eq 0 ]; then
    # skip index 0, that’s the first file—we already parsed it.
    continue
  fi

  metafile="$META_DIR/meta_part_$((idx + 1)).txt"
  # We'll need to figure out what TIMEBASE this file used (if any) and then shift each START/END.
  current_tb=""
  STATE="SKIP_GLOBAL"

  while IFS= read -r line; do
    # Detect start of a new chapter block
    if [[ "$line" =~ ^\[CHAPTER\] ]]; then
      STATE="IN_CHAP"
      CHAPS_OTHERS+=$'\n'"[CHAPTER]"$'\n'
      continue
    fi

    if [ "$STATE" != "IN_CHAP" ]; then
      # skip any “global” lines after first file
      continue
    fi

    # If we see a TIMEBASE= line, capture it (but do NOT emit it now):
    if [[ "$line" =~ ^TIMEBASE=(.*)$ ]]; then
      current_tb="${BASH_REMATCH[1]}"
      continue
    fi

    # If we see START= or END=, rebase it into the first file’s domain:
    if [[ "$line" =~ ^(START|END)=([0-9]+)$ ]]; then
      key="${BASH_REMATCH[1]}"
      val="${BASH_REMATCH[2]}"

      # If this file never set a TIMEBASE, assume it’s the same as base:
      if [ -z "$current_tb" ]; then
        current_tb="$TIMEBASE_BASE"
      fi

      den_sub=$(parse_den "$current_tb") # e.g. “48000” if TIMEBASE=1/48000

      # Convert “val” in sub-file’s sample‐units → seconds → base-file’s sample‐units:
      #   new_in_base = ( val / den_sub ) * den_base
      #   then shift by the cumulative offset (in base‐domain)
      val_in_sec=$(awk -v v="$val" -v d2="$den_sub" 'BEGIN { printf "%.6f", v/d2 }')
      val_in_first=$(awk -v vs="$val_in_sec" -v d1="$den_base" 'BEGIN { printf "%.0f", vs*d1 }')
      shifted_val=$((val_in_first + CUMULATIVE_OFFSET))

      CHAPS_OTHERS+="$key=$shifted_val"$'\n'
      continue
    fi

    # If it’s a title line, or any other “flags=” or “id=” line, we simply copy it verbatim:
    CHAPS_OTHERS+="$line"$'\n'
  done <"$metafile"

  # After processing this file’s chapters, we need to update CUMULATIVE_OFFSET
  # by adding this file’s last END (converted into base domain).
  # We can re‐scan its metadata to find its “max end” quickly:
  max_end_sub=0
  file_tb_for_max="$current_tb"
  while IFS= read -r cline; do
    if [[ "$cline" =~ ^(END)=([0-9]+)$ ]]; then
      candidate="${BASH_REMATCH[2]}"
      if ((candidate > max_end_sub)); then
        max_end_sub="$candidate"
      fi
    fi
  done <"$metafile"

  # Convert that sub‐file’s max_end_sub into base domain:
  den_sub2=$(parse_den "$file_tb_for_max")
  sub_in_sec=$(awk -v v="$max_end_sub" -v d2="$den_sub2" 'BEGIN { printf "%.6f", v/d2 }')
  sub_in_base=$(awk -v vs="$sub_in_sec" -v d1="$den_base" 'BEGIN { printf "%.0f", vs*d1 }')

  # Now bump up the cumulative offset:
  CUMULATIVE_OFFSET=$((CUMULATIVE_OFFSET + sub_in_base))
done

# -----------------------
#  5.  Compose the final metadata file:
#      • Start with GLOBAL tags from file1
#      • Append all chapters from file1 (CHAPS_FIRST)
#      • Then append the chapters collected in CHAPS_OTHERS,
#        but prefix each “[CHAPTER]” block with “TIMEBASE=…” for clarity.
# -----------------------
# Write the global tags:
printf "%s" "$GLOBAL" >"$META_COMBINED"

# Write the first file’s chapters verbatim:
printf "%s" "$CHAPS_FIRST" >>"$META_COMBINED"

# For all the “other” chapters, we ensure each block has TIMEBASE_BASE:
# (CHAPS_OTHERS already has leading “[CHAPTER]” lines, so just insert TIMEBASE after each)
{
  while IFS= read -r line; do
    if [[ "$line" == "[CHAPTER]" ]]; then
      echo
      echo "[CHAPTER]"
      echo "TIMEBASE=$TIMEBASE_BASE"
    else
      # Already contains “START=…”, “END=…”, “title=…”, etc.
      echo "$line"
    fi
  done <<<"$CHAPS_OTHERS"
} >>"$META_COMBINED"

# -----------------------
#  6.  Mux the combined metadata back onto the concatenated audio:
# -----------------------
echo ">>> Muxing chapters into the final ${OUT_EXT#\.}…"
ffmpeg -nostdin -y \
  -i "$TMP_AUDIO" \
  -i "$META_COMBINED" \
  -f "$container" \
  "${metadata_map_args[@]}" \
  "$FINAL_OUT"

# -----------------------
#  7.  Cleanup
# -----------------------
rm -f "$LISTFILE" "$TMP_AUDIO"
rm -rf "$META_DIR"
rm -f "$META_COMBINED"

echo ">>> Done!  Output file: $FINAL_OUT"
