import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { chromium } from "playwright";

test("each beach voice follows its level, the listener and master mute", async () => {
  const browser = await chromium.launch({ args: ["--js-flags=--random-seed=16"] });
  try {
    const page = await browser.newPage();
    const module = readFileSync(new URL("../src/audio.js", import.meta.url), "base64");
    const output = await page.evaluate(async (url) => {
      const { createBeachAudio } = await import(url);
      const voices = ["break", "wash", "pebbles", "wind"];
      const results = {};
      for (const name of voices) {
        const rate = 48000;
        const context = new OfflineAudioContext(2, 3 * rate, rate);
        const audio = createBeachAudio(context);
        const camera = { offshore: 2, height: 1, distance: 4, yaw: Math.PI / 2, pitch: -0.1 };
        const sources = {};
        for (const voice of voices) {
          sources[voice] = { x: 2, y: 1, z: 1, level: voice === name ? 1 : 0 };
        }
        audio.update(sources, camera);
        const steps = [
          () => (camera.yaw = -Math.PI / 2),
          () => (sources[name].level = 0.25),
          () => audio.setMuted(true),
          () => audio.setMuted(false),
          () => (camera.distance = 45),
        ];
        const pauses = steps.map((_, i) => context.suspend((i + 1) / 2));
        const rendering = context.startRendering();
        for (const [i, step] of steps.entries()) {
          await pauses[i];
          step();
          audio.update(sources, camera);
          await context.resume();
        }
        const buffer = await rendering;
        function segment(channel, step) {
          const samples = buffer.getChannelData(channel);
          return samples.subarray((step / 2 + 0.1) * rate, ((step + 1) / 2) * rate);
        }
        function rms(channel, step) {
          const samples = segment(channel, step);
          return Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
        }
        let crossings = 0;
        let gaps = 0;
        for (const [channel, step] of [[1, 0], [0, 1]]) {
          const samples = segment(channel, step);
          const threshold = rms(channel, step) * 0.1;
          for (let i = 1; i < samples.length; i++) {
            if (samples[i] * samples[i - 1] < 0) crossings++;
            if (Math.abs(samples[i]) < threshold) gaps++;
          }
        }
        results[name] = {
          crossings,
          gaps,
          right: rms(1, 0),
          left: rms(0, 0),
          turned: rms(0, 1),
          opposite: rms(1, 1),
          quiet: rms(0, 2),
          muted: rms(0, 3),
          resumed: rms(0, 4),
          distant: rms(0, 5),
        };
      }
      return results;
    }, `data:text/javascript;base64,${module}`);

    for (const [name, sound] of Object.entries(output)) {
      assert.ok(sound.right > 0.01 && sound.right > 5 * sound.left, `${name} on right`);
      assert.ok(sound.turned > 0.01 && sound.turned > 5 * sound.opposite, `${name} on left`);
      assert.ok(sound.quiet > 0 && sound.quiet < sound.turned * 0.6, `${name} fades`);
      assert.equal(sound.muted, 0, `${name} mutes`);
      assert.ok(sound.resumed > 0.001, `${name} resumes`);
      assert.ok(sound.distant < sound.resumed * 0.5, `${name} fades with distance`);
    }
    assert.ok(output.break.crossings < output.wind.crossings, "surf booms below the wind");
    assert.ok(output.wind.crossings < output.wash.crossings, "wash has a brighter hiss");
    assert.ok(output.pebbles.gaps > output.wash.gaps * 1.5, "quiet gaps between stone impacts");
  } finally {
    await browser.close();
  }
});
