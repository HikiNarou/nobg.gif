"""Builds the test GIFs that need Pillow (written to test/out/):

- pil_disp0..3.gif + .npy : 6-frame interlaced GIFs with each disposal mode, plus Pillow's
  composited frames as reference for the decoder test (t_pil.js).
- video_like.gif           : 480x360, 60 frames, textured static background with a moving
  subject; used for the "Latar statis" mode and performance tests.
"""
import math, pathlib
import numpy as np
from PIL import Image, ImageDraw, ImageSequence

OUT = pathlib.Path(__file__).resolve().parent / 'out'
OUT.mkdir(parents=True, exist_ok=True)

# A) disposal modes
W, H = 50, 40
frames = []
for k in range(6):
    a = np.zeros((H, W, 4), np.uint8)
    a[5 + k * 3:20 + k * 3, 4 + k * 5:22 + k * 5] = [(40 * k) % 256, 200, 255 - 30 * k, 255]
    a[0:3, :] = [255, 0, 0, 255] if k % 2 == 0 else [0, 0, 0, 0]
    frames.append(Image.fromarray(a, 'RGBA'))
for disp in range(4):
    f = OUT / f'pil_disp{disp}.gif'
    frames[0].save(f, save_all=True, append_images=frames[1:], duration=[30, 40, 50, 60, 70, 80],
                   loop=2, disposal=disp, optimize=False, interlace=True)
    ref = [np.asarray(fr.convert('RGBA')).copy() for fr in ImageSequence.Iterator(Image.open(f))]
    np.save(OUT / f'pil_disp{disp}.npy', np.stack(ref))

# B) "video" GIF with a textured, static background
W, H, N = 480, 360, 60
y, x = np.mgrid[0:H, 0:W]
bg = np.stack([120 + 60 * np.sin(x / 19) + 30 * np.cos(y / 13),
               100 + 50 * np.cos(x / 23 + y / 31),
               150 + 40 * np.sin(x * y / 2600)], -1).clip(0, 255).astype(np.uint8)
vid = []
for k in range(N):
    im = Image.fromarray(bg.copy())
    big = Image.new('RGBA', (W * 4, H * 4), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    cx, cy = (60 + k * 6) * 4, (180 + 60 * math.sin(k / 6)) * 4
    d.ellipse([cx - 160, cy - 160, cx + 160, cy + 160], fill=(250, 210, 40, 255), outline=(40, 30, 20, 255), width=20)
    d.ellipse([cx - 60, cy - 60, cx - 20, cy - 20], fill=(255, 255, 255, 255))
    sm = big.resize((W, H), Image.LANCZOS)
    im.paste(sm, (0, 0), sm)
    vid.append(im.convert('RGB'))
vid[0].save(OUT / 'video_like.gif', save_all=True, append_images=vid[1:], duration=50, loop=0)

# C) load limits (e2e.py): over the frame limit, and over the pixel limit, as GIF and as APNG.
# Every frame differs (a moving dot) so Pillow does not merge identical frames.
def dots(W, H, N):
    out = []
    for k in range(N):
        a = np.full((H, W, 3), 255, np.uint8)
        a[H // 3:2 * H // 3, W // 3:2 * W // 3] = [30, 90, 200]
        a[(k // W) % H, k % W] = [200, 30, 30]
        out.append(Image.fromarray(a))
    return out
for name, (W, H, N) in {'many_frames': (40, 30, 1500), 'big_pixels': (1000, 800, 64)}.items():
    fr = dots(W, H, N)
    fr[0].save(OUT / f'{name}.gif', save_all=True, append_images=fr[1:], duration=40, loop=0)
    fr[0].save(OUT / f'{name}.png', save_all=True, append_images=fr[1:], duration=40, loop=0)
print('fixtures ok:', ', '.join(sorted(p.name for p in OUT.glob('pil_disp*.gif'))), '+ video_like.gif, many_frames.*, big_pixels.*')
