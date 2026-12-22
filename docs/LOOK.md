# Judging the beach

Pick a study below and match its camera angle, framing, light and stage of the wash. The photographs
come from [different beaches](../reference/SOURCES.md). Use each for the particular effect it shows.
[look.json](look.json) gives the sample rectangles, targets and tolerances measured on the stored JPEGs.
Each study takes its name from its photograph.

From the repository root, run `npm ci` once. Use a full-size PNG from a
[real GPU capture](../AGENTS.md). For example, with a downward view of the foam in `frame.png`, run

```sh
node scripts/look.mjs measure swash-foam frame.png
node scripts/look.mjs compare swash-foam frame.png pair.png
```

`measure` prints each target, tolerance, frame value and PASS or FAIL as JSON. Check the statuses.
A mismatch still exits successfully. Input and command errors exit nonzero.
`compare` puts the photograph on the left and the frame on the right at native size, aligned at the top
with black padding below the shorter panel. View at 100%. Check the shape and continuity of the rim,
the variety of holes and the way sand shows through. Matching the median hole size alone can hide a
repeating pattern.

## Study map

| Study | Scene owner | Where to look |
|---|---|---|
| [postcard-golden-hour](../reference/postcard-golden-hour.jpg) | Shoreline | Thin surf lines turning along the shaded beach below the bluff |
| [swash-eye](../reference/swash-eye.jpg) | Swash | Dark line beneath the scalloped lip in the foreground |
| [swash-foam](../reference/swash-foam.jpg) | Foam | Dark cell gaps at left and the continuous white rim near lower centre |
| [sand-caustics](../reference/sand-caustics.jpg) | Shallows | Broad cells between light ridges in the upper left |
| [wet-sand-sheen](../reference/wet-sand-sheen.jpg) | Wet sand | Warm cloud reflected just right of centre, fading to matte sand below |
| [dry-sand-ripples](../reference/dry-sand-ripples.jpg) | Dry sand | Dark lee slopes across the mid-distance ripple train |
| [waterline-rocks](../reference/waterline-rocks.jpg) | Rocks | Cool highlights above the dark base of the central boulder |
| [intertidal-detail](../reference/intertidal-detail.jpg) | Intertidal life | Bright barnacle plates below the green weed |
| [shells-pebbles](../reference/shells-pebbles.jpg) | Shells and pebbles | Bands across the central pink shell against a dark pebble |
| [swell-light](../reference/swell-light.jpg) | Swell | Green face under the sunlit crest offshore at upper left |
| [open-sea-glitter](../reference/open-sea-glitter.jpg) | Sea surface | Broken glints just below the horizon |
| [sky-golden-hour](../reference/sky-golden-hour.jpg) | Sky | Spread of warm light above the sun into cooler sky |
| [cloud-shadows](../reference/cloud-shadows.jpg) | Clouds | Dark patch on silver-blue water in the lower right |
| [overcast](../reference/overcast.jpg) | Sky lighting | Dark green curling face between grey sky and pale foreground water |
| [wind-sea](../reference/wind-sea.jpg) | Breaking waves | Bright plume lifting off the diagonal breaker |

## Reading a target

Each region is `[x, y, width, height]` in reference pixels from the top left. The tool scales each
edge by the frame-to-photo size ratio on that axis and rounds to the nearest pixel. There is no
automatic alignment. A displaced wave can put the sky in the face sample. Check the panels before
adjusting the material.

- **Colour** (`rgb`) averages each 8-bit sRGB channel in the region. Alpha is ignored.
- **Light** (`ratio`) divides the mean relative luminance of `region` by that of `over`. Each pixel
  uses sRGB decoded to linear light on 0–1, with luminance `0.2126 R + 0.7152 G + 0.0722 B`.
- **Scale** scans every row (`x`) or column (`y`). A bright run stays at or above the luminance
  `threshold`, a dark run below it. Discard runs touching either end of the scan and those shorter
  than `minRun` (reference pixels scaled along the scan, rounded, at least one frame pixel).
  Pool the remaining lengths (`width`) or distances between consecutive retained centres on each
  line (`spacing`). Report the median converted back to reference pixels. These are projected
  lengths. For example, a foam gap measures a horizontal cut through a cell, and the rim measures
  a vertical cut through the white band.

The stored tolerances are absolute and inclusive. Colour allows a shift of 8–23 levels per channel,
with more room in irregular highlights. Ratios allow about 20% of the reference value and lengths
about 25%, rounded to half-pixel steps. These are tuning allowances for exposure and pattern variation.
Measurements and absolute differences are rounded to three decimals. Every colour channel must pass.
An empty region, a zero divisor or fewer than three feature samples gives `null` and FAIL.
