export const TIERS = [
  { name: 'low', scale: 0.5 },
  { name: 'medium', scale: 0.75 },
  { name: 'high', scale: 1 },
];

export function createQuality({ software, refreshMs }) {
  const highest = TIERS.length - 1;
  const windowFrames = Math.round(500 / refreshMs);
  const cadenceSlack = 0.08;
  const retryBelow = TIERS.map(() => Infinity);
  const previousRun = TIERS.map(() => 0);
  let mode = 'auto';
  let tier = software ? 0 : highest;
  let frames = 0;
  let elapsed = 0;
  let stallDebtMs = 0;
  let runWindows = 0;
  let successfulWindows = 0;
  let steadyWindows = 0;
  let totalCost = 0;

  function setTier(next) {
    tier = next;
    frames = elapsed = 0;
    stallDebtMs = runWindows = 0;
    successfulWindows = steadyWindows = totalCost = 0;
  }

  function select(choice) {
    const index = TIERS.findIndex(({ name }) => name === choice);
    if (software || (choice !== 'auto' && index < 0)) return;
    mode = choice;
    setTier(mode === 'auto' ? highest : index);
    retryBelow.fill(Infinity);
    previousRun.fill(0);
  }

  function sample(intervalMs, costMs) {
    if (software || mode !== 'auto') return;

    // A hitch is isolated again once the cadence allowance covers the lost refreshes.
    stallDebtMs = Math.max(0, stallDebtMs - cadenceSlack * refreshMs);
    if (intervalMs > 2 * refreshMs) {
      const isolated = stallDebtMs === 0;
      stallDebtMs = Math.max(stallDebtMs, intervalMs - refreshMs);
      if (isolated) intervalMs = 2 * refreshMs;
    }
    elapsed += intervalMs;
    totalCost += costMs;
    if (++frames < windowFrames) return;
    const cadence = elapsed / (frames * refreshMs);
    frames = elapsed = 0;
    runWindows++;

    if (cadence > 1.04) {
      successfulWindows = steadyWindows = totalCost = 0;
      if (cadence > 1 + cadenceSlack && tier > 0) {
        previousRun[tier] = runWindows;
        setTier(tier - 1);
      }
      return;
    }

    // Observe at least ten seconds and twice the last run to outlast periodic overloads.
    if (retryBelow[tier] !== Infinity && ++successfulWindows >= Math.max(20, 2 * previousRun[tier])) {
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
