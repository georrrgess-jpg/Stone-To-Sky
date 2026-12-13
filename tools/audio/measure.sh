#!/bin/bash
# Loudness of every game audio file: integrated LUFS, true peak, and the share of energy above 5 kHz and below
# 120 Hz (bright or boomy files are the ones that tire the ear over a long session). Used to set CUE_GAIN and
# SAMPLE levels / low-pass values in src/audio.ts.
# usage: bash tools/audio/measure.sh
cd "$(dirname "$0")/../../assets/audio" || exit 1
lufs() { ffmpeg -nostdin -hide_banner -i "$1" -af "$2ebur128=peak=true" -f null - 2>&1 | grep -E "^\s+I:" | grep -oE "[-0-9.]+"; }
printf "%-24s %8s %8s %8s %8s\n" file seconds LUFS hi5k lo120
for f in music/*.mp3 sfx/*.mp3; do
  d=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$f")
  printf "%-24s %8.1f %8s %8s %8s\n" "$f" "$d" "$(lufs "$f" "")" "$(lufs "$f" "highpass=f=5000,highpass=f=5000,")" "$(lufs "$f" "lowpass=f=120,lowpass=f=120,")"
done
