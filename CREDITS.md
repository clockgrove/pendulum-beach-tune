# Credits

## Libraries and browser tools

| Library or tool | Source | Licence | Use |
|---|---|---|---|
| Playwright and Playwright Core | [Microsoft Playwright](https://github.com/microsoft/playwright) | [Apache-2.0](https://github.com/microsoft/playwright/blob/main/LICENSE) | Browser tests |
| Chromium Headless Shell | [Chromium](https://www.chromium.org/) | [BSD-3-Clause and third-party licences](https://chromium.googlesource.com/chromium/src/+/main/LICENSE) | Test browser |
| SwiftShader | [SwiftShader](https://swiftshader.googlesource.com/SwiftShader/) | [Apache-2.0](https://swiftshader.googlesource.com/SwiftShader/+/HEAD/LICENSE.txt) | Software rendering in tests |
| jpeg-js 0.4.4 | [Eugene Ware](https://github.com/eugeneware/jpeg-js) | [BSD-3-Clause](https://unpkg.com/jpeg-js@0.4.4/LICENSE) | Reference photo and rock texture decoding |
| glTF Transform Core 4.5.1 | [Don McCurdy and contributors](https://github.com/donmccurdy/glTF-Transform) | [MIT](https://unpkg.com/@gltf-transform/core@4.5.1/LICENSE.md) | Offline scan import |
| meshoptimizer 1.3.0 | [Arseny Kapoulkine and contributors](https://github.com/zeux/meshoptimizer) | [MIT](https://unpkg.com/meshoptimizer@1.3.0/LICENSE.md) | Offline mesh simplification |
| pngjs 7.0.0 | [Luke Page, original contributors and Kuba Niegowski](https://github.com/pngjs/pngjs) | [MIT](https://unpkg.com/pngjs@7.0.0/LICENSE) | Smoke test screenshots and frame comparisons |

## Rock scans

| Poly Haven model | Artists | Licence |
|---|---|---|
| [Boulder 01](https://polyhaven.com/a/boulder_01) | Rico Cilliers | [CC0 1.0](https://polyhaven.com/license) |
| [Namaqualand Boulder 02](https://polyhaven.com/a/namaqualand_boulder_02) | Greg Zaal (photography), Rico Cilliers (modelling) | [CC0 1.0](https://polyhaven.com/license) |

For [the embedded meshes](src/scans.js), we welded coincident vertices, simplified each scan to
4,000 triangles and sampled its 1K diffuse map at the surviving vertices. Each mesh fits a unit
box with its longest horizontal dimension along the x axis.

## Reference photographs

See the [reference notes](reference/SOURCES.md) for edits and the role of each photograph.

| File | Source on Wikimedia Commons | Author | Licence |
|---|---|---|---|
| [malibu-coast.jpg](reference/malibu-coast.jpg) | [Point Dume Malibu scattered clouds](https://commons.wikimedia.org/wiki/File:Point_Dume_Malibu_scattered_clouds.jpg) | Cecily Breeding (Cecilybreeding) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| [postcard-golden-hour.jpg](reference/postcard-golden-hour.jpg) | [Rhossili Sunset](https://commons.wikimedia.org/wiki/File:Rhossili_Sunset.jpg) | Sm01792 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| [swash-eye.jpg](reference/swash-eye.jpg) | [Sunset rolling waves](https://commons.wikimedia.org/wiki/File:Sunset_rolling_waves.jpg) | Mingiki | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| [swash-foam.jpg](reference/swash-foam.jpg) | [Wave Receding on the Sand](https://commons.wikimedia.org/wiki/File:Wave_Receding_on_the_Sand.jpg) | Alabama Extension (ACES, Justin Miller) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| [sand-caustics.jpg](reference/sand-caustics.jpg) | [Caustics Shallow Water Pic1](https://commons.wikimedia.org/wiki/File:Caustics_Shallow_Water_Pic1.png) | Peacelovedeathmetal2 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| [wet-sand-sheen.jpg](reference/wet-sand-sheen.jpg) | [Reflections of clouds on wet sand](https://commons.wikimedia.org/wiki/File:Reflections_of_clouds_on_wet_sand.jpg) | בר | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| [dry-sand-ripples.jpg](reference/dry-sand-ripples.jpg) | [Carpinteria State Beach (15806142661)](https://commons.wikimedia.org/wiki/File:Carpinteria_State_Beach_(15806142661).jpg) | Tony Webster | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) |
| [shells-pebbles.jpg](reference/shells-pebbles.jpg) | [Pebbles and Shells, Paignton Beach](https://commons.wikimedia.org/wiki/File:Pebbles_and_Shells,_Paignton_Beach.jpg) | Partonez | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| [wet-rocks.jpg](reference/wet-rocks.jpg) | [Waves crashing on rocks at bay shore at sunset (7611313822)](https://commons.wikimedia.org/wiki/File:Waves_crashing_on_rocks_at_bay_shore_at_sunset_(7611313822).jpg) | D Coetzee from San Mateo, CA, USA | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| [rock-life.jpg](reference/rock-life.jpg) | [Fucus spiralis (spiral wrack) & barnacles at low tide (Bar Harbor, Mt. Desert Island, Maine, USA) 1](https://commons.wikimedia.org/wiki/File:Fucus_spiralis_(spiral_wrack)_%26_barnacles_at_low_tide_(Bar_Harbor,_Mt._Desert_Island,_Maine,_USA)_1.jpg) | James St. John | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) |
| [open-sea-glitter.jpg](reference/open-sea-glitter.jpg) | [Norderney, Strand, Sonnenuntergang -- 2025 -- 9089](https://commons.wikimedia.org/wiki/File:Norderney,_Strand,_Sonnenuntergang_--_2025_--_9089.jpg) | Dietmar Rabich | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| [lit-swell.jpg](reference/lit-swell.jpg) | [Sunset reflected in the sea's waves (Unsplash)](https://commons.wikimedia.org/wiki/File:Sunset_reflected_in_the_sea%27s_waves_(Unsplash).jpg) | Austin Neill arstyy | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| [wave-face.jpg](reference/wave-face.jpg) | [Waveface](https://commons.wikimedia.org/wiki/File:Waveface.jpg) | Mats Stafseng Einarsen | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| [sky-golden-hour.jpg](reference/sky-golden-hour.jpg) | [Sunset in Jazan](https://commons.wikimedia.org/wiki/File:Sunset_in_Jazan.jpg) | MrJoker07 | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| [cloud-shadows.jpg](reference/cloud-shadows.jpg) | [Cloud shadows on the sea](https://commons.wikimedia.org/wiki/File:Cloud_shadows_on_the_sea.jpg) | Joi | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) |
| [overcast.jpg](reference/overcast.jpg) | [McCluresBeach](https://commons.wikimedia.org/wiki/File:McCluresBeach.jpg) | Stephen Lea (Seglea on English Wikipedia) | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| [windy-sea.jpg](reference/windy-sea.jpg) | [Sangenjo, La Lanzada 07](https://commons.wikimedia.org/wiki/File:Sangenjo,_La_Lanzada_07.jpg) | LBM1948 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
