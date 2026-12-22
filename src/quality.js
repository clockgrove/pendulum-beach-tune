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
  let steadyWindows = 0;
  let totalCost = 0;

  function select(choice) {
    const index = TIERS.findIndex(({ name }) => name === choice);
    if (software || (choice !== 'auto' && index < 0)) return;
    mode = choice;
    tier = mode === 'auto' ? highest : index;
    retryBelow.fill(Infinity);
    frames = elapsed = steadyWindows = totalCost = 0;
  }

  function sample(intervalMs, costMs) {
    if (software || mode !== 'auto') return;

    // Count a long stall as one missed refresh so a single hitch can't drop a tier.
    elapsed += Math.min(intervalMs, 2 * refreshMs);
    totalCost += costMs;
    if (++frames < windowFrames) return;
    const cadence = elapsed / (frames * refreshMs);
    frames = elapsed = 0;

    if (cadence > 1.04) {
      if (cadence > 1.08 && tier > 0) tier--;
      steadyWindows = totalCost = 0;
      return;
    }

    if (++steadyWindows < 4) return;
    const cost = totalCost / (steadyWindows * windowFrames);
    steadyWindows = totalCost = 0;
    retryBelow[tier] = Infinity;

    if (tier < highest && cost < 0.9 * refreshMs && cost < retryBelow[tier + 1]) {
      // If this tier fails before two steady seconds, require a cheaper run to retry it.
      retryBelow[tier + 1] = 0.85 * cost;
      tier++;
    }
  }

  return {
    get tier() { return tier; },
    get mode() { return mode; },
    select,
    sample,
  };
}
