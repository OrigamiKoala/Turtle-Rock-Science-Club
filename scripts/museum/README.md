# Museum assets

The museum at `/museum` loads files from `public/museum/`. Most of them are built offline by the two scripts here, then committed. You only need this folder to change the building, the furniture, the cases or the light. Puzzle and text changes need none of it.

## Rebuild

```
python -m venv venv && venv/bin/pip install bpy numpy pillow
venv/bin/python scripts/museum/build.py <work dir> --res 0.65 --spp 32 --only life
venv/bin/python scripts/museum/pack.py  <work dir> public/museum --only life
```

- `build.py` reads `src/components/museum/layout.json` and `materials.json`, the same files the site uses. It models the rooms in Blender and path-traces the light with Cycles. Leave out `--only` to do all six rooms. Each room takes from several minutes up to about half an hour on four CPU cores.
- `pack.py` denoises the lightmaps (Open Image Denoise, included with `bpy`), writes them as WebP, and compresses the models. It needs `npx @gltf-transform/cli`. `--gt` sets the command.
- `build.py --keeplm` keeps the last lightmaps and only redoes the light on furniture and case objects.
- After you move anything in `layout.json`, run `npm run test:museum`. It checks that every table and case can still be reached on foot.

`<work dir>` holds the downloads, which are not committed:

| Path | Content |
|---|---|
| `ph_mod/<name>/<name>.gltf` | Poly Haven models at 1k |
| `opt/*.glb` | Smithsonian scans, simplified with `gltf-transform simplify` and turned upright |
| `src_tex/sky.hdr` | Poly Haven `kloofendal_48d_partly_cloudy_puresky`, 2k |
| `avg.json` | average linear color of each floor and wall texture, used for bounced light |
| `font.ttf` | Hedvig Letters Serif, for the wall lettering |

## How the light works

Rooms and large furniture use lightmaps (`lm_*.webp`). Small objects store light per vertex (`COLOR_0`). Both hold the square root of the real value, and `bake.json` holds the scale. Reflections come from one cube map per room, captured when the page loads. The floor mirror is drawn live, on high quality only.

`emitPower` in `materials.json` is a lamp's brightness in the bake. `show` is how bright the same lamp looks on screen.

## Sources and licences

| Asset | Source | Licence given by the source |
|---|---|---|
| Triceratops horridus | Smithsonian `3d_package:d8c623be-4ebc-11ea-b77f-2e728ce88125` | CC0 in the Open Access API |
| Apollo 11 Command Module | Smithsonian `3d_package:d8c6457e-4ebc-11ea-b77f-2e728ce88125` | CC0 in the Open Access API |
| Smilodon canine | Smithsonian `19a0e367-a669-499b-b8c6-6809e5c4a249` | CC0 in the Open Access API |
| Fossil whale MPC 677, Cerro Ballena | Smithsonian `a4068a00-9712-4c8e-8948-a9e2ea27fe0a` | CC0 in the Open Access API |
| Other case objects, trees, wall and floor textures, sky | [Poly Haven](https://polyhaven.com) | CC0 |
| Moon color and height | NASA SVS, [CGI Moon Kit](https://svs.gsfc.nasa.gov/4720) (Lunar Reconnaissance Orbiter) | public domain |
| Lettering | Hedvig Letters Serif, Google Fonts | OFL 1.1 |

The Smithsonian records say CC0, but at least one page of its 3D viewer also shows a non-commercial notice. The club's use is non-commercial. Check with the Smithsonian before any commercial use.

The tables, the instruments on them, the pendulum and all screens are made by the code in `src/components/museum/`.
