export const TIERS = [
  { name: "Low", scale: 0.5 },
  { name: "Medium", scale: 0.75 },
  { name: "High", scale: 1 },
];

export function estimateRefresh(intervalsMs) {
  const valid = intervalsMs.filter(ms => Number.isFinite(ms) && ms > 0);
  valid.sort((a, b) => a - b);
  return valid[Math.floor(valid.length / 2)] ?? 1000 / 60;
}

export function createQuality({ targetMs, software }) {
  const highest = TIERS.length - 1;
  let index = software ? 0 : highest;
  let auto = true;
  let frames = 0;
  let elapsed = 0;
  let work = 0;
  let smoothWindows = 0;
  const retryBelow = TIERS.map(() => targetMs);

  function resetWindow() {
    frames = elapsed = work = 0;
  }

  function choose(tier) {
    if (software) return;
    auto = tier === null;
    if (!auto) index = tier;
    resetWindow();
    smoothWindows = 0;
    retryBelow.fill(targetMs);
  }

  function sample(intervalMs, workMs) {
    if (software || !auto) return;

    // One long stall should count as one missed refresh.
    elapsed += Math.min(intervalMs, 2 * targetMs);
    work += Math.min(workMs, 2 * targetMs);
    if (++frames < 30) return;
    const cadence = elapsed / frames / targetMs;
    const meanWork = work / frames;
    resetWindow();

    if (cadence > 1.08) {
      if (index > 0) index--;
      smoothWindows = 0;
      return;
    }

    if (cadence > 1.04 || meanWork >= retryBelow[index]) {
      smoothWindows = 0;
      return;
    }

    if (++smoothWindows < 3) return;
    smoothWindows = 0;
    if (index > 0) retryBelow[index - 1] = targetMs;
    if (index < highest) {
      // If this upgrade fails, require a real drop in cost at the lower tier before retrying.
      retryBelow[index] = meanWork * 0.85;
      index++;
    }
  }

  return {
    get index() { return index; },
    get auto() { return auto; },
    choose,
    sample,
  };
}
