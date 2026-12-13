#!/bin/bash
# Turn generated audio into game-ready files.
# Usage: bash tools/audio/process.sh <raw-dir>
#   <raw-dir> holds plan_early/mid/late.mp3 (calm, -18 LUFS), theme.mp3, battle_early.mp3, battle_mid.mp3, battle_late.mp3, boss.mp3, victory.mp3, defeat.mp3
#   and sfx_<name>.mp3. Writes assets/audio/music/*.mp3 and assets/audio/sfx/*.mp3.
# Music: trailing silence trimmed, loudness matched to -16 LUFS, 96 kbps stereo.
# Effects: silence trimmed at both ends, loudness matched to -14 LUFS (short sounds), 64 kbps mono.
set -e
RAW="$1"
OUT="$(cd "$(dirname "$0")/../.." && pwd)/assets/audio"
mkdir -p "$OUT/music" "$OUT/sfx"
for f in theme battle_early battle_mid battle_late boss victory defeat plan_early plan_mid plan_late; do
  LUFS=-16; case $f in plan_*) LUFS=-18;; esac  # calm between-wave layers sit a little lower
  [ -f "$RAW/$f.mp3" ] || { echo "missing $f"; continue; }
  ffmpeg -nostdin -v error -y -i "$RAW/$f.mp3" \
    -af "areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.05,areverse,loudnorm=I=$LUFS:TP=-1.5:LRA=11" \
    -ar 44100 -ac 2 -b:a 96k "$OUT/music/$f.mp3"
  echo "music $f $(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT/music/$f.mp3")s $(du -k "$OUT/music/$f.mp3" | cut -f1)KB"
done
for p in "$RAW"/sfx_*.mp3; do
  n=$(basename "$p" .mp3); n=${n#sfx_}
  # skip near-silent results (the effect model sometimes returns an empty clip)
  rms=$(ffmpeg -nostdin -hide_banner -i "$p" -af astats=metadata=0 -f null - 2>&1 | grep -m1 "RMS level dB" | grep -oE "[-0-9.]+$")
  if awk "BEGIN{exit !($rms < -45)}"; then echo "skip $n (rms $rms dB)"; rm -f "$OUT/sfx/$n.mp3"; continue; fi
  # trimming both ends can stall ffmpeg on some clips: fall back to trimming the start only
  timeout 20 ffmpeg -nostdin -v error -y -i "$p" \
    -af "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.03,areverse,afade=t=in:d=0.004,loudnorm=I=-14:TP=-1:LRA=7" \
    -ar 44100 -ac 1 -b:a 64k "$OUT/sfx/$n.mp3" ||
  ffmpeg -nostdin -v error -y -i "$p" \
    -af "silenceremove=start_periods=1:start_threshold=-45dB,afade=t=in:d=0.004,afade=t=out:st=2.6:d=0.4,loudnorm=I=-14:TP=-1:LRA=7" \
    -ar 44100 -ac 1 -b:a 64k "$OUT/sfx/$n.mp3"
  echo "sfx $n $(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT/sfx/$n.mp3")s"
done
