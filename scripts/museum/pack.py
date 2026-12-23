"""
Turns build.py's raw output into what the site loads:
  lightmaps  -> denoised, sqrt-encoded 8-bit WebP + scale in bake.json
  room/props -> meshopt-compressed GLB with WebP textures (needs npx @gltf-transform/cli)

  python pack.py <work dir> <public/museum dir> [--gt "npx gltf-transform"] [--texsize 1024]
"""
import json, os, subprocess, sys
import numpy as np
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
W, PUB = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
GT = (sys.argv[sys.argv.index('--gt') + 1] if '--gt' in sys.argv else 'npx gltf-transform').split()
OUT = os.path.join(W, 'out'); os.makedirs(PUB, exist_ok=True)

import ctypes, glob, importlib.util
_l = ctypes.CDLL(glob.glob(os.path.join(os.path.dirname(importlib.util.find_spec('bpy').origin), 'lib', 'libOpenImageDenoise.so*'))[0])
_v, _s = ctypes.c_void_p, ctypes.c_size_t
_l.oidnNewDevice.restype = _v; _l.oidnNewDevice.argtypes = [ctypes.c_int]; _l.oidnCommitDevice.argtypes = [_v]
_l.oidnNewFilter.restype = _v; _l.oidnNewFilter.argtypes = [_v, ctypes.c_char_p]
_l.oidnSetSharedFilterImage.argtypes = [_v, ctypes.c_char_p, _v, ctypes.c_int, _s, _s, _s, _s, _s]
_l.oidnCommitFilter.argtypes = [_v]; _l.oidnExecuteFilter.argtypes = [_v]; _l.oidnReleaseFilter.argtypes = [_v]
_l.oidnSetFilterBool.argtypes = [_v, ctypes.c_char_p, ctypes.c_bool]
_l.oidnGetDeviceError.argtypes = [_v, ctypes.POINTER(ctypes.c_char_p)]
_dev = _l.oidnNewDevice(1); _l.oidnCommitDevice(_dev)          # 1 = CPU
def denoise(a):
    """Open Image Denoise (ships inside bpy), HDR filter."""
    a = np.ascontiguousarray(a, 'f4'); o = np.zeros_like(a); h, w = a.shape[:2]; f = _l.oidnNewFilter(_dev, b'RT'); _l.oidnSetFilterBool(f, b'hdr', True)
    for n, b in ((b'color', a), (b'output', o)): _l.oidnSetSharedFilterImage(f, n, b.ctypes.data, 3, w, h, 0, 0, 0)
    _l.oidnCommitFilter(f); _l.oidnExecuteFilter(f); e = ctypes.c_char_p()
    if _l.oidnGetDeviceError(_dev, ctypes.byref(e)): raise RuntimeError(e.value)
    _l.oidnReleaseFilter(f); return o

meta = json.load(open(os.path.join(PUB, 'bake.json'))) if os.path.exists(os.path.join(PUB, 'bake.json')) else {}
def lm(r):
    p = os.path.join(OUT, f'lm_{r}.npy')
    if not os.path.exists(p): return
    a = np.load(p).astype('f4'); a = denoise(a); hi = float(np.percentile(a, 99.7)) * 1.15; meta[r] = round(hi, 4)
    s = np.sqrt(np.clip(a / hi, 0, 1)) * 255; s = s + np.random.default_rng(1).uniform(-.5, .5, s.shape)      # dither against banding
    Image.fromarray(np.clip(s + .5, 0, 255).astype('u1')[::-1]).save(os.path.join(PUB, f'lm_{r}.webp'), quality=90, method=5)
rooms = sys.argv[sys.argv.index('--only') + 1].split(',') if '--only' in sys.argv else ['atrium', 'matter', 'life', 'energy', 'computing', 'space']
def glb(n):
    src = os.path.join(OUT, n + '.glb')
    if not os.path.exists(src): return
    size = '2048' if n in ('props_atrium', 'props_space') else '1024'
    subprocess.run([*GT, 'optimize', src, os.path.join(PUB, n + '.glb'), '--compress', 'meshopt', '--texture-compress', 'webp', '--texture-size', size, '--simplify', 'false', '--flatten', 'false', '--join', 'false', '--instance', 'false', '--palette', 'false', '--prune-attributes', 'false'], check=True, stdout=subprocess.DEVNULL)
with ThreadPoolExecutor(3) as ex:
    [lm(r) for r in rooms]; list(ex.map(glb, [f'{k}_{r}' for r in rooms for k in ('room', 'props')]))
json.dump(meta, open(os.path.join(PUB, 'bake.json'), 'w')); print(meta)
