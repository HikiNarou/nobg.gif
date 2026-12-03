#!/usr/bin/env bash
# Runs the whole test suite from a fresh copy. Needs: Node 18+, Python 3 with Pillow, numpy and
# Playwright, Chrome/Chromium, and `npm install` done once (for the mediabunny module).
# ffprobe/ffmpeg are optional (WebM/MP4 checks are skipped without them).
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
step "Independent output check";        python3 test/verify_outputs.py
printf '\nSemua tahap uji lolos.\n'
