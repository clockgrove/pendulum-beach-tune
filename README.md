# pendulum-beach-tune

[Visit the beach](https://clockgrove.github.io/pendulum-beach-tune/) in a WebGPU browser with
graphics acceleration enabled. Start at the edge of the wash and look down the Malibu shoreline
at golden hour. The sky, light, water and sand are generated on the GPU. The beach slopes from dry,
windblown sand to wet sand dotted with shells, pebbles and scanned boulders.
[The brief](docs/BRIEF.md) describes the full scene we're building toward.

![The default view on a real GPU, with golden light reflected in the rocky shallows](docs/frames/default/beach.png)

Drag with a mouse or finger, or use the arrow keys to look around. Hold **W** or **S** or the
on-screen arrows to walk along the shore. Press **C** or tap **Crouch** to lower your eyes to
the waterline. Press **C** again or tap **Stand** to get up.

Tap or click anywhere to start the sound. Use **Sound** (the speaker icon on small screens) or
press **M** to mute or turn it back on. With the controls hidden (`hud=0`), tap or click the
beach again to toggle sound, or press **M**. Dragging still turns the camera. A paused view
keeps playing the mix at that instant.

Web Audio synthesizes the sound in the page. Breaking waves drive a low boom, moving shallow
water hisses, and the retreating wash rattles the pebbles. The wind grows louder with speed
and comes from upwind. Turn, walk or crouch to hear how the sounds shift around you.

Open **Weather** to slide the sun from golden hour down to dusk, change cloud cover or
adjust wind speed. This works in any view, even while paused. Tab to a control and use
the arrow keys to adjust it. Press Escape to close the panel and resume looking around.

## Repeat a view

Open [a paused view](https://clockgrove.github.io/pendulum-beach-tune/?t=12&seed=8&tier=high)
or [watch the open sea](https://clockgrove.github.io/pendulum-beach-tune/?view=sea&wind=6&direction=250).
Try `wind=1`, `wind=6` and `wind=14` to compare calm, moderate and rough water.

| Parameter | Effect |
| --- | --- |
| `view=wash` | Start crouched 20 cm above the waterline, looking down through the wash at the sand. |
| `view=swash` | Start crouched on the sand looking along the moving edge of the wash. |
| `view=wet` | Start crouched looking down at the sand as the wash recedes. Use a 1280 × 1280 viewport to match the wet-sand reference. |
| `view=rock` | Start crouched beside a boulder, 20 cm above the waterline. |
| `view=shore` | Stand and look along the beach with the sand in the foreground. |
| `t=12` | Freeze the scene at 12 seconds. Omit it for live animation and frame timing. |
| `seed=8` | Use the same procedural detail. Any string works. |
| `view=sea` | Start 6 m offshore facing the sun with a 22° vertical field of view. Omit for the shore. |
| `sun=5` | Set the sun's height in degrees above the horizon, clamped from −3 (dusk) to 5 (golden hour, the default). |
| `clouds=clear` | Choose `clear` (the default), `scattered` or `overcast`. |
| `wind=6` | Set wind speed in m/s, clamped to 0–25. The default is 6. Swell remains at zero wind. |
| `direction=250` | Set the direction the wind travels in degrees from along the shore (+Z) toward the sea (+X at 90°). The default is 250°. |
| `tier=high` | Choose `low`, `medium` or `high`. By default the device determines the tier. |
| `hud=0` | Hide telemetry and controls for a clean capture. |

Use the same viewport, device and tier for comparisons. Wait for `window.beachReady` after
navigation, camera movement or weather changes so the GPU can finish accumulating samples.
On a machine with the [GPU capture service](AGENTS.md), run

```sh
node scripts/gpu-capture.mjs --out shots --ready 'window.beachReady' \
  '/index.html?view=wet&t=10.5&seed=8&tier=high&hud=0@1280x1280' \
  '/index.html?t=12&seed=8&tier=high&hud=0@1920x1080' \
  '/index.html?t=12&seed=8&tier=high&hud=0@390x844'
```

## Check frame timing

Use the [GPU capture service](AGENTS.md) to measure the live default view after warm-up.

```sh
node scripts/check-performance.mjs OUTPUT_DIRECTORY
```

The overlay counts frames completed by the GPU. On high, the live renderer schedules
a frame every 16 ms independently of the display refresh rate. A slower display can
show fewer frames than the GPU completes.

The check saves the desktop and phone overlays as `desktop.png` and `phone.png`, plus the
1920 × 1080 still above as `beach.png`. Both tiers run on the same GPU. The desktop target is
60 FPS at 1920 × 1080 on high. For the phone viewport at 390 × 844 on low, the check uses
30 FPS (33.3 ms per frame) as a working target because the [look spec](docs/LOOK.md)
doesn't specify a phone frame time. After warm-up, the check requires every complete
overlay interval over at least five seconds to meet its tier's minimum FPS before rounding.

## Read the swash

After each `renderer.render(...)`, sound code can read `renderer.swash` without waiting for the GPU.
The renderer advances the shallow water at 40 Hz using the scene time and uploads the same fields
to the shaders. Repeated samples of a paused view reuse the grid.

Read `depth` in metres, `vx` (seaward) and `vz` (alongshore) in m/s, and `breaking` from 0 to 1.
For column `i` and row `j`, index each array at `j * width + i`. The cell centre is
`(x0 + i * spacing, z0 + j * spacing)` in metres. Treat these arrays as read-only and copy
any samples you need to keep. The renderer reuses them and moves the grid as you walk.

## Run locally

Serve this directory with `python3 -m http.server 8000 --bind 127.0.0.1` and open
[localhost](http://localhost:8000/). The site requires no build. Pushes to `main` publish
`index.html` and `src/` through GitHub Pages.

To run the unit tests and a small software WebGPU render with Node.js 26, run

```sh
npm ci
npx playwright install --only-shell chromium
npm test
```

The `ci` job installs the browser automatically. Judge the image on full-size real GPU captures.

The project is built by [Pendulum](https://github.com/clockgrove/pendulum), which turns GitHub
issues into reviewed, merged pull requests with a coding agent. Follow the closed Objective issues
to see how each part was made.

## License

The code is [MIT licensed](LICENSE). See [credits](CREDITS.md) for third-party libraries and
[photo sources](reference/SOURCES.md) for the reference images.
