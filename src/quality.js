export const TIERS = [
  { name: 'low', scale: 0.5 },
  { name: 'medium', scale: 0.75 },
  { name: 'high', scale: 1 },
];

export function createQuality({ software, refreshMs }) {
  const highest = TIERS.length - 1;
  const windowFrames = Math.round(500 / refreshMs);
  const retryBelow = TIERS.map(() => Infinity);
  let mode = 'auto';
  let tier = software ? 0 : highest;
  let frames = 0;
  let elapsed = 0;
  let stalled = false;
  let stalledPreviously = false;
  let successfulWindows = 0;
  let steadyWindows = 0;
  let totalCost = 0;

  function setTier(next) {
    tier = next;
    frames = elapsed = 0;
    stalled = stalledPreviously = false;
    successfulWindows = steadyWindows = totalCost = 0;
  }

  function select(choice) {
    const index = TIERS.findIndex(({ name }) => name === choice);
    if (software || (choice !== 'auto' && index < 0)) return;
    mode = choice;
    setTier(mode === 'auto' ? highest : index);
    retryBelow.fill(Infinity);
  }

  function sample(intervalMs, costMs) {
    if (software || mode !== 'auto') return;

    // Forgive one isolated hitch, but charge recurring stalls their full duration.
    if (intervalMs > 2 * refreshMs) {
      if (!stalled && !stalledPreviously) intervalMs = 2 * refreshMs;
      stalled = true;
    }
    elapsed += intervalMs;
    totalCost += costMs;
    if (++frames < windowFrames) return;
    const cadence = elapsed / (frames * refreshMs);
    frames = elapsed = 0;
    stalledPreviously = stalled;
    stalled = false;

    if (cadence > 1.04) {
      successfulWindows = steadyWindows = totalCost = 0;
      if (cadence > 1.08 && tier > 0) setTier(tier - 1);
      return;
    }

    // Ten seconds at display rate validates the climb through this tier.
    if (retryBelow[tier] !== Infinity && ++successfulWindows === 20) {
      retryBelow.fill(Infinity, 0, tier + 1);
    }

    if (++steadyWindows < 4) return;
    const cost = totalCost / (steadyWindows * windowFrames);
    steadyWindows = totalCost = 0;

    if (tier < highest && cost < 0.9 * refreshMs && cost < retryBelow[tier + 1]) {
      // Periodic misses can follow several steady windows, so keep the retry cost across them.
      retryBelow[tier + 1] = 0.85 * cost;
      setTier(tier + 1);
    }
  }

  return {
    get tier() { return tier; },
    get mode() { return mode; },
    select,
    sample,
  };
}
