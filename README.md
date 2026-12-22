# pendulum-beach-tune

A Malibu beach at the golden hour, live in the browser on WebGPU: the story is [docs/BRIEF.md](docs/BRIEF.md).

It is built by [Pendulum](https://github.com/clockgrove/pendulum), which turns GitHub issues into reviewed, merged pull
requests with a coding agent. Each part of the scene is an Objective issue; follow the closed ones to see how it was
made.

## Visit the beach

[Open Malibu](https://clockgrove.github.io/pendulum-beach-tune/) in a WebGPU browser.
To run locally, serve the checkout with `python3 -m http.server 8000 --bind 127.0.0.1` and open
[localhost](http://127.0.0.1:8000/). The site needs no build step.

- Drag the beach or use the arrow keys to look around.
- Hold either Walk arrow or press W or S to move along the shore.
- Choose Crouch or press C to lower your eyes to the wash. Repeat to stand.

The top-right control shows the current tier, how it was selected, frames per second and mean time between
rendered frames. Automatic starts at High and adapts to the display's measured refresh interval. Choose
High, Medium or Low to draw at 100%, 75% or 50% of the display resolution on each axis. Select Automatic
to resume adaptation. Software rendering stays at Low.

## Reproduce a view

Append `?t=4&seed=1` to freeze the waves at four seconds with seed 1. Both parameters accept finite numbers.
Omit `t` to animate or omit `seed` to use 1. A frozen view keeps its starting tier and replaces live timing
with “Frozen” so reloads on the same device at the same viewport reproduce the frame. You can still move
the camera. Wait for `window.beachReady` to become true after the frozen frame finishes or the first
live timing measurement is available.

On a machine with the GPU capture service, save a full-size still with

```sh
node scripts/gpu-capture.mjs --out shots --ready window.beachReady '/?t=4&seed=1@1920x1080'
```

For development, `npm ci` installs the test dependencies. Run `npm test` for unit tests and
`npm run test:full` for the browser smoke test.

## License

Code: MIT ([LICENSE](LICENSE)). Third-party assets and libraries: [CREDITS.md](CREDITS.md). Reference photographs:
[reference/SOURCES.md](reference/SOURCES.md).
