"""Compares Pillow's palette quantizers with ours on the images q_bench.js wrote (run that first)."""
import pathlib
import numpy as np
from PIL import Image
OUT = pathlib.Path(__file__).resolve().parent.parent / 'out'
for kind in ['noise', 'smooth']:
    a = np.frombuffer((OUT / f'raw_{kind}.bin').read_bytes(), dtype=np.uint8).reshape(120, 160, 4)[:, :, :3]
    im = Image.fromarray(a)
    for name, m in [('median cut', Image.Quantize.MEDIANCUT), ('max coverage', Image.Quantize.MAXCOVERAGE), ('fast octree', Image.Quantize.FASTOCTREE)]:
        q = im.quantize(255, method=m, dither=Image.Dither.NONE).convert('RGB')
        print(f'{kind:6} Pillow {name:12} MAE {np.abs(np.asarray(q, dtype=int) - a).mean():.2f}')
