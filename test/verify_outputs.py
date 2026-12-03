"""Independent check of the files e2e.py exported (test/out/export.*), with tools other than the app:
Pillow for GIF/WebP, ffprobe/ffmpeg for WebM/MP4 (skipped when not installed).
Expects 16 frames of 70 ms (1.12 s), an endless loop for GIF/WebP, and real alpha in WebM.
"""
import shutil, subprocess, sys, pathlib
import numpy as np
from PIL import Image, ImageSequence

OUT = pathlib.Path(__file__).resolve().parent / 'out'
fails = []
def check(cond, msg):
    print(('ok   ' if cond else 'FAIL ') + msg)
    if not cond: fails.append(msg)

masks = {}
for ext in ('gif', 'webp'):
    f = OUT / f'export.{ext}'
    if not f.exists():
        check(False, f'{f.name} tidak ada (jalankan e2e.py dulu)'); continue
    im = Image.open(f)
    frames, durs = [], []
    for fr in ImageSequence.Iterator(im):
        frames.append(np.asarray(fr.convert('RGBA'))); durs.append(fr.info.get('duration'))
    a = np.stack(frames)[..., 3]
    masks[ext] = a > 127
    check(len(frames) == 16 and set(durs) == {70} and im.info.get('loop') == 0,
          f'{f.name}: {len(frames)} frame, durasi {sorted(set(durs))} ms, loop {im.info.get("loop")}, transparan {(a == 0).mean():.0%}, semi-transparan {((a > 0) & (a < 255)).mean():.1%}')
if len(masks) == 2:
    diff = int((masks['gif'] != masks['webp']).sum())
    check(diff < masks['gif'].size * 0.002, f'transparansi GIF dan WebP konsisten di semua frame (beda {diff} px)')

if shutil.which('ffprobe'):
    # MP4 falls back from H.264 to HEVC/VP9/AV1 in browsers without an H.264 encoder (e.g. Playwright's Chromium), as in app.js
    for ext, codecs in (('webm', ('vp9',)), ('mp4', ('h264', 'hevc', 'vp9', 'av1'))):
        f = OUT / f'export.{ext}'
        if not f.exists():
            print(f'SKIP {f.name} tidak ada'); continue
        r = subprocess.run(['ffprobe', '-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries',
                            'stream=codec_name,nb_read_frames:stream_tags=alpha_mode:format=duration', '-of', 'default=nw=1', str(f)],
                           capture_output=True, text=True).stdout
        info = dict(l.replace('TAG:', '').split('=', 1) for l in r.split() if '=' in l)
        check(info.get('codec_name') in codecs and info.get('nb_read_frames') == '16' and abs(float(info.get('duration', 0)) - 1.12) < 0.01,
              f'{f.name}: codec {info.get("codec_name")}, {info.get("nb_read_frames")} frame, durasi {info.get("duration")} dtk' + (f', alpha_mode {info.get("alpha_mode")}' if ext == 'webm' else ''))
    f = OUT / 'export.webm'
    if f.exists() and shutil.which('ffmpeg'):
        png = OUT / 'webm_frame0.png'
        subprocess.run(['ffmpeg', '-v', 'error', '-c:v', 'libvpx-vp9', '-i', str(f), '-frames:v', '1', '-y', str(png)], check=False)
        if png.exists():
            a = np.asarray(Image.open(png).convert('RGBA'))[..., 3]
            check((a < 10).mean() > 0.3, f'WebM benar-benar berisi alfa: {(a < 10).mean():.0%} piksel transparan di frame 1')
else:
    print('SKIP WebM/MP4: ffprobe tidak terpasang')
print('\n' + (f'{len(fails)} GAGAL' if fails else 'semua lolos'))
sys.exit(1 if fails else 0)
