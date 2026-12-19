# Measuring the beach

Match a photograph to the part of the [story](BRIEF.md) you are reviewing. Compare a full-size frame from
a real GPU beside the photo. Start with the crop, aspect ratio, horizon, sun position and stage of the wave.
Even a small shift can move a sample from foam to sand. Check the named patches and scan lines visually
before interpreting a mismatch.

From the repository root, install the locked dependencies once with `npm ci`. Give the command the photo's
filename without its extension and a matching sRGB PNG, for example

```sh
node scripts/measure-look.mjs swash-foam frame.png
```

Each line is JSON with the target's `name`, fixed `target`, measured `actual`, absolute `tolerance` and
`pass`. Exit status 0 means all targets passed, 1 means a mismatch and 2 means invalid input or a command error.
Pixels inside the selected view's boxes and scan lines must be opaque. An alpha value below 255 there
gives status 2. Transparency elsewhere has no effect.
A passing frame still needs a full-size visual review. These samples cannot judge motion or detail elsewhere.

## Capture all 17 studies

From the repository root on a machine with the [GPU capture service](../AGENTS.md#a-real-gpu) running
and `GPU_CAPTURE` set, run

```sh
node scripts/check-look.mjs shots > look.json
```

Each [study](../src/studies.js) pairs a camera pose with a time, seed and weather settings. The command
opens the beach page at 1920 × 1080 on high with the HUD hidden and waits for `window.beachReady` for
each view. It copies the original PNGs into `shots/`, replacing files with the same names. The JSON report
records the GPU `adapter` and a `frames` array. Each frame includes its `view`, replay `path`, PNG `file`,
console messages and all measurement `rows` in the format above.

Even if a target misses, the command saves every frame and reports every row. The default check exits 1
for any miss and 0 when all rows pass. To collect measurements during development, run
`node scripts/check-look.mjs shots --report > look.json`. This mode exits 0 even for misses.
Both modes exit 2 for input or capture errors.

Open each PNG at full size beside the matching photograph in the index below. For example, compare
`shots/swash-foam.png` with `reference/swash-foam.jpg`. Check that the scan crosses the foam rim and
that the sampled opening belongs to a foam cell. To revisit a frame, [serve the checkout](../README.md#run-locally)
and open the report's `path` on that server using the same GPU and viewport.

## View index

[look-targets.json](look-targets.json) gives the complete recipe for each row, including the coordinates,
thresholds and tolerances read by the command. Follow a view link to see its photo. For each row, divide
the **first** patch's mean luminance by each subsequent patch's mean luminance in order. For example,
the foam rim is 3.1238 times as bright as bare sand and 6.4393 times as bright as the wash.
W and H stand for the full image width and height. A feature size is the visible span along the scan line.

| View | Mean sRGB (R, G, B) | Luminance ratios | Projected feature |
| --- | --- | --- | --- |
| [swash-foam](../reference/swash-foam.jpg) | foam rim (221.04, 225.81, 242.23)<br>bare sand (147.66, 132.44, 122.81)<br>wash (97.09, 95.53, 89.68) | 3.1238<br>6.4393 | foam cell opening width 0.033594 W<br>swash rim width 0.048066 H |
| [sand-caustics](../reference/sand-caustics.jpg) | lit ridge (220.13, 205.23, 172.03)<br>cell interior (141.10, 127.59, 104.92) | 2.8440 | caustic cell spacing 0.111523 W |
| [dry-sand-ripples](../reference/dry-sand-ripples.jpg) | sunlit sand (144.00, 112.22, 73.10)<br>ripple shadow (82.70, 68.14, 55.67) | 2.6974 | ripple shadow spacing 0.124219 W |
| [swash-eye](../reference/swash-eye.jpg) | golden reflection (218.28, 176.69, 86.40)<br>breaking foam (102.74, 85.28, 67.46)<br>sand (88.63, 68.50, 48.15) | 4.4900<br>7.4843 | breaking swash width 0.138696 H |
| [wet-sand-sheen](../reference/wet-sand-sheen.jpg) | sky reflection (202.30, 193.29, 170.12)<br>draining sand (97.82, 81.59, 72.33)<br>sky (222.34, 204.83, 174.49) | 5.9360<br>0.8641 | foam edge width 0.037500 H |
| [wet-rocks](../reference/wet-rocks.jpg) | lit water (186.67, 196.45, 200.70)<br>wet rock (52.95, 49.33, 46.27) | 17.1357 | rock spur width 0.078125 W |
| [rock-life](../reference/rock-life.jpg) | barnacles (165.46, 159.16, 153.12)<br>seaweed (69.32, 58.24, 50.17) | 5.9643 | barnacle patch width 0.039301 H |
| [shells-pebbles](../reference/shells-pebbles.jpg) | shell (210.91, 213.87, 216.22)<br>pebble (97.61, 76.82, 76.42) | 7.6345 | white shell width 0.129688 W |
| [wave-face](../reference/wave-face.jpg) | green face (105.10, 138.13, 101.54)<br>deep water (84.08, 108.18, 113.92)<br>crest mist (240.51, 236.53, 233.66) | 1.6061<br>0.2667 | crest spray width 0.146853 H |
| [lit-swell](../reference/lit-swell.jpg) | backlit crest (228.14, 154.60, 110.71)<br>trough (195.51, 123.45, 95.70)<br>horizon glow (253.43, 251.02, 236.54) | 1.5352<br>0.4318 | swell crest spacing 0.111241 H |
| [open-sea-glitter](../reference/open-sea-glitter.jpg) | glitter path (119.50, 80.34, 44.53)<br>side water (49.15, 42.15, 40.51) | 5.2844 | glitter band spacing 0.012309 H |
| [cloud-shadows](../reference/cloud-shadows.jpg) | sunlit sea (92.81, 116.99, 143.68)<br>shaded sea (32.61, 81.05, 123.89)<br>cloud (197.03, 199.16, 200.47) | 2.2278<br>0.3015 | cloud shadow width 0.064062 W |
| [windy-sea](../reference/windy-sea.jpg) | breaking water (182.52, 192.70, 200.17)<br>offshore water (24.85, 43.33, 59.49)<br>windblown mist (143.68, 165.25, 183.34) | 17.1217<br>1.5074 | blown spray width 0.063529 H |
| [overcast](../reference/overcast.jpg) | grey sky (176.42, 189.57, 183.46)<br>sea (103.63, 128.32, 130.21)<br>sand (87.49, 89.99, 75.49) | 2.4695<br>4.9003 | sea stack width 0.047500 W |
| [malibu-coast](../reference/malibu-coast.jpg) | cloud top (192.37, 192.61, 194.37)<br>cloud base (115.50, 117.41, 118.93)<br>blue sky (93.08, 136.55, 176.48) | 2.9176<br>2.3043 | cloud bank width 0.067187 H |
| [sky-golden-hour](../reference/sky-golden-hour.jpg) | sun glow (253.14, 233.47, 167.75)<br>upper sky (155.33, 172.15, 181.90)<br>sea (47.04, 50.93, 49.36) | 2.0668<br>24.4954 | sun disc width 0.014844 W |
| [postcard-golden-hour](../reference/postcard-golden-hour.jpg) | horizon sky (253.92, 249.43, 202.78)<br>bay (134.49, 129.74, 125.18)<br>sand (106.39, 86.50, 81.45) | 4.1369<br>8.9550 | headland width 0.130208 H |

Use [the photo credits](../reference/SOURCES.md) to check location, lighting and provenance. Point Dume
anchors the Malibu coastline. The other views include studies from different beaches and times of day.
Use `lit-swell` for successive low-sun crests and `wave-face` for green transmission in brighter daylight.
The swash viewpoint is an estimate of standing eye height. The wet-rocks exposure blurs the moving water.
The cloud shadows are seen from above, so their apparent size applies only to that aerial view.
Keep the original 400 × 300 framing for the small overcast study when checking pixel counts.
All scales describe the projection in that photograph. Converting to metres would require camera and distance data.

## Reading the measurements

Use the stored pixels as sRGB with no rotation, colour adjustment or resizing. Coordinates start at the
top left, with x increasing rightward and y downward. Multiply x by W and y by H, then round each down
to a pixel index. Include the start of each interval and exclude the end.

- **Colour.** A region's `box` is [left, top, right, bottom]. Average the 8-bit codes in each channel
  independently across every pixel in the box. The resulting `rgb` ranges from 0 to 255.
- **Light.** For each pixel, first divide each channel by 255. Linearize each result c using
  `c / 12.92` for c ≤ 0.04045 and `((c + 0.055) / 1.055) ^ 2.4` otherwise, where ^ means exponentiation.
  Relative luminance Y is `0.2126 R + 0.7152 G + 0.0722 B` using those linear channels.
  Average Y over each box separately. For `between: [A, B]`, divide the mean Y in A by the mean Y in B.
- **Scan line.** For `axis` x, read one row at y = `at` from x = `from` to x = `to`. For y, read down
  one column at x = `at` over the specified y interval. A run is a contiguous group of pixels with
  Y ≥ `threshold` for `bright`, or Y ≤ `threshold` for `dark`. Count only pixels inside the scan.
  Discard runs shorter than `minRun` times the full axis length (default zero).
- **Size.** For `width`, take the length of the longest surviving run, including for vertical scans.
  For `spacing`, use the median distance between successive run centres. Each centre is halfway between
  the run's start and exclusive end. For an even number of gaps, average the two middle gaps after sorting.
  Divide either result by W for an x scan or H for a y scan.

In `swash-foam` (1280 × 853), the opening is a dark chord across one hole in the lace.
On row 424, search x in [166, 235) at Y ≤ 0.45. Pixels 180 through 222 give 43 / 1280 = 0.033594 W
when rounded. For the bright leading rim, scan down column 428 in [629, 733) at Y ≥ 0.55.
Pixels 648 through 688 give 41 / 853 = 0.048066 H. The backlit foam in `swash-eye`
appears dark against reflected sunlight.

In `lit-swell` (1280 × 854), columns 700–719 sample the sunlit breaking crest on rows 221–224
and the trough below it on rows 247–251. Farther right, scan column 940 over rows [200, 315)
at Y ≥ 0.33 for runs of at least 0.002 H. The distant breaker and nearer crest give runs [211, 213)
and [304, 310). Their centres are 95 pixels apart, giving a projected spacing of 0.111241 H.

In `sand-caustics`, five bright ridge crossings give four gaps with a median of 142.75 pixels.
This estimates the distance across the cells. In `dry-sand-ripples`, the 1% minimum run filters
individual grains, leaving six dark bands with a median separation of 159 pixels.

## Interpreting a comparison

The stored targets round channel means to two decimal places, ratios to four and feature fractions to six.
The command compares unrounded observations with the inclusive interval from target − tolerance to
target + tolerance. Allow 12 code values in **each** channel, 20% of the published ratio or 25% of the
published feature fraction. These are starting points for review. The foam opening, for example, passes
from 0.0251955 W to 0.0419925 W. An empty box, a zero denominator, no qualifying run for width or fewer
than two for spacing gives `actual: null` and fails. A low-resolution frame can lose thin ridges entirely.

## Reproducing a reference

To check a view against its own values, decode the original JPEG with the locked `jpeg-js` decoder.
The example prints the raw [measurements](../scripts/look.mjs), then encodes those same RGBA pixels
with `pngjs` for the comparison. Run in the repository root and substitute any view name in the first line.

```sh
view=swash-foam
frame=$(mktemp)
node --input-type=module - "$view" "$frame" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { measure } from './scripts/look.mjs';

const [view, frame] = process.argv.slice(2);
const targets = JSON.parse(readFileSync('docs/look-targets.json', 'utf8'));
const image = jpeg.decode(readFileSync('reference/' + view + '.jpg'));
console.log(measure(image, targets[view]));
writeFileSync(frame, PNG.sync.write(image));
JS
node scripts/measure-look.mjs "$view" "$frame"
rm "$frame"
```
