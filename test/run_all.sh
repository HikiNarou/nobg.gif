#!/usr/bin/env bash
# Runs the whole test suite from a fresh copy. Needs: Node 18+, Python 3 with Pillow, numpy and
# Playwright, Chrome/Chromium, and `npm install` done once (for the mediabunny module).
# ffprobe/ffmpeg are optional (WebM/MP4 checks and the video input test are skipped without them).
# Playwright's own Chromium has no H.264 decoder; set CHROME_PATH to Chrome/Edge to also test H.264 MP4/MOV input.
set -euo pipefail
cd "$(dirname "$0")/.."
step() { printf '\n== %s\n' "$1"; }
step "Build dist/index.html";           python3 build.py
step "GIF encoder/decoder round trip";  node test/t_gif.js
step "Fixtures (Pillow)";               python3 test/make_fixtures.py
step "Decoder vs Pillow";               node test/t_pil.js
step "Matting accuracy";                node test/t_matte.js
step "Static background + brushes";     node test/t_plate.js
step "Static background, dithered GIF"; node test/t_plate2.js
step "Browser end-to-end";              python3 test/e2e.py
step "Web Workers, cancel, fallback";   python3 test/e2e_worker.py
step "Video input (MP4, WebM, MOV)";    python3 test/e2e_video.py
step "Independent output check";        python3 test/verify_outputs.py
printf '\nSemua tahap uji lolos.\n'
