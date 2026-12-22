export const TIERS = [
  { name: 'low', scale: 0.5 },
  { name: 'medium', scale: 0.75 },
  { name: 'high', scale: 1 },
];

export function createQuality({ software, refreshMs }) {
  const highest = TIERS.length - 1;
  const windowFrames = Math.round(500 / refreshMs);
  const cadenceSlack = 0.08;
  const promotionWindows = 4;
  const sustainedWindows = 20;
  const retryBelow = TIERS.map(() => Infinity);
  const recentRuns = TIERS.map(() => []);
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
    // Overload intervals can alternate, and a promotion delay can shorten a run.
    const runs = recentRuns[tier];
    const recurring = next < tier && runs.some(previous =>
      Math.abs(runWindows - previous) <= promotionWindows ||
      (runWindows >= previous / 2 && runWindows <= previous * 2)
    );
    if (successfulWindows === sustainedWindows && !recurring) {
      retryBelow.fill(Infinity, 0, tier + 1);
    }
    if (next < tier) {
      if (runs.length === 4) runs.shift();
      runs.push(runWindows);
    }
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
    for (const runs of recentRuns) runs.length = 0;
  }

  function sample(intervalMs, costMs) {
    if (software || mode !== 'auto') return;

    // A hitch is isolated again once the cadence allowance covers the lost refreshes.
    if (intervalMs > (1 + cadenceSlack) * refreshMs) {
      const isolated = stallDebtMs === 0;
      stallDebtMs += intervalMs - refreshMs;
      if (isolated) intervalMs = Math.min(intervalMs, 2 * refreshMs);
    } else {
      stallDebtMs = Math.max(0, stallDebtMs - cadenceSlack * refreshMs);
    }
    elapsed += intervalMs;
    totalCost += costMs;
    if (++frames < windowFrames) return;
    const cadence = elapsed / (frames * refreshMs);
    frames = elapsed = 0;
    runWindows++;

    // Remember ten steady seconds even if the overload builds over several windows.
    if (successfulWindows < sustainedWindows) {
      successfulWindows = cadence <= 1.04 ? successfulWindows + 1 : 0;
    }
    if (cadence > 1.04) {
      steadyWindows = totalCost = 0;
      if (cadence > 1 + cadenceSlack && tier > 0) {
        setTier(tier - 1);
      }
      return;
    }

    if (++steadyWindows < promotionWindows) return;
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
