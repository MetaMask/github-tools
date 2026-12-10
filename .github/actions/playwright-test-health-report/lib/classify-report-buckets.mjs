function historicalBroken(test) {
  return test.historicalBrokenCount ?? test.brokenCount ?? 0;
}

function historicalFlaky(test) {
  return test.historicalFlakyCount ?? test.flakyCount ?? 0;
}

function historicalInfra(test) {
  return test.historicalInfraCount ?? test.infraCount ?? 0;
}

export function instabilityScore(test) {
  return historicalBroken(test) + historicalFlaky(test);
}

// Smoothed rate (count / (totalRuns + 1)) normalizes across run frequencies
// while preventing tiny samples like 1/1 from outranking 9/10.
function smoothedRate(count, totalRuns) {
  return count / (Math.max(totalRuns ?? 1, 1) + 1);
}

function compareBySeverity(rateA, countA, rateB, countB) {
  if (rateB !== rateA) {
    return rateB - rateA;
  }
  return countB - countA;
}

export function partitionSummary(summary) {
  const infraItems = [];
  const brokenItems = [];
  const flakyItems = [];

  for (const test of summary) {
    const infra = historicalInfra(test);
    const broken = historicalBroken(test);
    const flaky = historicalFlaky(test);

    if (infra > 0 || test.latestClassification === 'infra') {
      infraItems.push(test);
      continue;
    }

    const failedAllRuns =
      broken > 0 && (test.passedCount ?? 0) === 0 && flaky === 0;
    if (test.latestClassification === 'broken' || failedAllRuns) {
      brokenItems.push(test);
      continue;
    }

    if (broken > 0 || flaky > 0 || test.latestClassification === 'flaky') {
      flakyItems.push(test);
    }
  }

  infraItems.sort((a, b) => {
    const countA = historicalInfra(a);
    const countB = historicalInfra(b);
    return compareBySeverity(
      smoothedRate(countA, a.totalRuns),
      countA,
      smoothedRate(countB, b.totalRuns),
      countB,
    );
  });

  brokenItems.sort((a, b) => {
    const countA = historicalBroken(a);
    const countB = historicalBroken(b);
    const primary = compareBySeverity(
      smoothedRate(countA, a.totalRuns),
      countA,
      smoothedRate(countB, b.totalRuns),
      countB,
    );
    if (primary !== 0) {
      return primary;
    }
    return instabilityScore(b) - instabilityScore(a);
  });

  flakyItems.sort((a, b) => {
    const scoreA = instabilityScore(a);
    const scoreB = instabilityScore(b);
    const primary = compareBySeverity(
      smoothedRate(scoreA, a.totalRuns),
      scoreA,
      smoothedRate(scoreB, b.totalRuns),
      scoreB,
    );
    if (primary !== 0) {
      return primary;
    }
    return historicalBroken(b) - historicalBroken(a);
  });

  return { brokenItems, flakyItems, infraItems };
}

export function allocateBucketSlots(topN, counts) {
  if (!Number.isFinite(topN) || topN <= 0) {
    return { maxBroken: 0, maxFlaky: 0, maxInfra: 0 };
  }

  const { broken = 0, flaky = 0, infra = 0 } = counts;

  let maxBroken = Math.min(
    broken,
    Math.max(Math.ceil(topN * 0.5), broken > 0 ? 2 : 0),
  );
  let maxFlaky = Math.min(
    flaky,
    Math.max(Math.ceil(topN * 0.35), flaky > 0 ? 2 : 0),
  );
  let maxInfra = Math.min(
    infra,
    Math.max(Math.ceil(topN * 0.15), infra > 0 ? 1 : 0),
  );

  // Trim if minimums exceeded topN (e.g. very small topN)
  while (maxBroken + maxFlaky + maxInfra > topN) {
    if (maxFlaky > 0) {
      maxFlaky -= 1;
    } else if (maxInfra > 0) {
      maxInfra -= 1;
    } else if (maxBroken > 0) {
      maxBroken -= 1;
    }
  }

  let remaining = topN - (maxBroken + maxFlaky + maxInfra);

  // Distribute spare capacity in severity order: broken -> infra -> flaky
  const buckets = [
    { key: 'broken', available: broken - maxBroken, max: maxBroken },
    { key: 'infra', available: infra - maxInfra, max: maxInfra },
    { key: 'flaky', available: flaky - maxFlaky, max: maxFlaky },
  ];

  for (const bucket of buckets) {
    if (remaining <= 0) {
      break;
    }
    const extra = Math.min(remaining, bucket.available);
    bucket.max += extra;
    remaining -= extra;
  }

  const byKey = Object.fromEntries(
    buckets.map((bucket) => [bucket.key, bucket.max]),
  );

  return {
    maxBroken: byKey.broken,
    maxFlaky: byKey.flaky,
    maxInfra: byKey.infra,
  };
}

export function groupSummaryByProject(summary) {
  const { brokenItems, flakyItems, infraItems } = partitionSummary(summary);
  const byProject = new Map();

  const ensureProject = (projectName) => {
    const key = projectName || 'default';
    if (!byProject.has(key)) {
      byProject.set(key, { projectName: key, brokenItems: [], flakyItems: [] });
    }
    return byProject.get(key);
  };

  for (const item of brokenItems) {
    ensureProject(item.projectName).brokenItems.push(item);
  }
  for (const item of flakyItems) {
    ensureProject(item.projectName).flakyItems.push(item);
  }

  const projectGroups = Array.from(byProject.values()).sort((a, b) =>
    a.projectName.localeCompare(b.projectName),
  );

  return { brokenItems, flakyItems, infraItems, projectGroups };
}

export function allocateProjectSlots(topN, projectCounts) {
  if (projectCounts.length === 0 || topN <= 0) {
    return new Map();
  }

  const state = projectCounts.map(({ projectName, total }) => ({
    projectName,
    total,
    allocated: 0,
  }));

  let remaining = topN;
  while (remaining > 0) {
    const eligible = state
      .filter((entry) => entry.allocated < entry.total)
      .sort((a, b) => {
        const remainingDiff = b.total - b.allocated - (a.total - a.allocated);
        if (remainingDiff !== 0) {
          return remainingDiff;
        }
        return a.projectName.localeCompare(b.projectName);
      });
    if (eligible.length === 0) {
      break;
    }

    const share = Math.max(1, Math.floor(remaining / eligible.length));
    for (const entry of eligible) {
      if (remaining <= 0) {
        break;
      }
      const grant = Math.min(share, entry.total - entry.allocated, remaining);
      entry.allocated += grant;
      remaining -= grant;
    }
  }

  return new Map(state.map((entry) => [entry.projectName, entry.allocated]));
}

export function formatRunRate(count, totalRuns) {
  if (!totalRuns || totalRuns <= 0) {
    return `${count}x`;
  }
  return `${count}/${totalRuns} runs`;
}

export function formatFlakyHistory(test) {
  const parts = [];
  const broken = historicalBroken(test);
  const flaky = historicalFlaky(test);

  if (broken > 0) {
    parts.push(`failed ${formatRunRate(broken, test.totalRuns)}`);
  }
  if (flaky > 0) {
    parts.push(`flaky ${formatRunRate(flaky, test.totalRuns)}`);
  }

  return parts.length > 0 ? parts.join(', ') : 'flaky';
}
