# galaksi

A spinning 3D spiral galaxy in your browser: about 12,000 stars, zero libraries, no WebGL. It's plain Canvas 2D plus a little trigonometry.

*Semesta kecil di dalam browser.*

**Live demo:** https://siamsubekti.github.io/galaksi/

## Features

- Hand-written 3D: particles are rotated (yaw, pitch, galaxy spin) and perspective-projected onto a 2D canvas each frame
- Additive glow from pre-rendered gradient sprites, grouped by color bucket so the canvas changes state as rarely as possible
- Drag to orbit with inertia, scroll or pinch to zoom, double-click to reset
- Live controls: star count, number of arms, spin, scatter, core and edge colors
- "Acak galaksi" randomizes everything; "Simpan PNG" saves the current frame
- Twinkling background stars, `prefers-reduced-motion` support, and rendering pauses when the tab is hidden

## Run it

There's no build step. Open `index.html` directly, or serve the folder:

```bash
python -m http.server 5173
```

Then visit http://localhost:5173.

## How it works

Each star gets a radius `r` (biased toward the center), sits on one of `n` arms, and is twisted by `r * spin`. Random offsets that grow with `r` give the arms their thickness. Every frame:

1. Rotate around Y by the galaxy's own angle
2. Rotate by the camera's yaw (Y) and pitch (X)
3. Push it away by the camera distance and project: `screen = center + point * focal / z`
4. Draw a glow sprite whose size and opacity shrink with depth

Everything lives in [`galaxy.js`](galaxy.js).

## License

MIT
