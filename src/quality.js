const tiers = ["low", "medium", "high"];
const firstProbe = 3;
const maxProbe = 120;

export function isSoftwareAdapter(info = {}) {
  const { vendor, architecture, device, description } = info;
  return (
    Boolean(info.isFallbackAdapter) ||
    /swiftshader|llvmpipe|lavapipe|softpipe|software|basic render driver|\b(warp|cpu)\b/i.test(
      [vendor, architecture, device, description].join(" "),
    )
  );
}

export class QualityController {
  #software;
  #targetMs;
  #level;
  #automatic = true;
  #frames = 0;
  #elapsed = 0;
  #smoothWindows = 0;
  #timedFrames = 0;
  #timedMs = 0;
  #probeDelay = tiers.map(() => firstProbe);

  constructor({ software, targetMs }) {
    if (!(targetMs > 0 && Number.isFinite(targetMs))) {
      throw new RangeError("Expected a positive display interval");
    }
    this.#software = software;
    this.#targetMs = targetMs;
    this.#level = software ? 0 : tiers.length - 1;
  }

  get tier() {
    return tiers[this.#level];
  }

  get automatic() {
    return this.#automatic;
  }

  select(mode) {
    if (mode !== "auto" && !tiers.includes(mode))
      throw new RangeError("Unknown tier");
    const before = this.tier;
    this.#automatic = mode === "auto";
    if (!this.#automatic && !this.#software) this.#level = tiers.indexOf(mode);
    if (before !== this.tier) this.#resetTiming();
    this.#probeDelay.fill(firstProbe);
    this.#reset();
  }

  #reset() {
    this.#frames = 0;
    this.#elapsed = 0;
    this.#smoothWindows = 0;
  }

  #resetTiming() {
    this.#timedFrames = 0;
    this.#timedMs = 0;
  }

  sample(frameMs) {
    const before = this.tier;
    this.#adapt(frameMs);
    // The interval ending on an automatic switch belongs to the old tier.
    if (before !== this.tier || !(frameMs > 0)) {
      this.#resetTiming();
      return;
    }
    this.#timedFrames++;
    this.#timedMs += frameMs;
    if (this.#timedMs < 400) return;
    const average = this.#timedMs / this.#timedFrames;
    this.#resetTiming();
    return average;
  }

  #adapt(frameMs) {
    if (this.#software || !this.#automatic) return;
    if (!(frameMs > 0 && frameMs < 1000)) {
      this.#reset();
      return;
    }

    // One display-second of samples. A lone stall costs at most one missed refresh.
    this.#elapsed += Math.min(frameMs, 2 * this.#targetMs);
    if (++this.#frames < Math.round(1000 / this.#targetMs)) return;
    const load = this.#elapsed / (this.#frames * this.#targetMs);
    this.#frames = 0;
    this.#elapsed = 0;

    // Leave a dead band for jitter. Only sustained near-vsync output earns a probe.
    this.#smoothWindows =
      load <= 1.015 ? Math.min(maxProbe, this.#smoothWindows + 1) : 0;
    if (load > 1.05 && this.#level > 0) {
      this.#level--;
    } else if (
      this.#level < tiers.length - 1 &&
      this.#smoothWindows >= this.#probeDelay[this.#level]
    ) {
      // Vsync hides spare capacity. Back off separately at each failed boundary.
      this.#probeDelay[this.#level] = Math.min(
        maxProbe,
        this.#probeDelay[this.#level] * 4,
      );
      this.#level++;
    } else {
      if (this.#level > 0 && this.#smoothWindows >= 10) {
        this.#probeDelay[this.#level - 1] = firstProbe;
      }
      return;
    }
    this.#reset();
  }
}
