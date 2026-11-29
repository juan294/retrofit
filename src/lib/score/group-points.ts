interface WeightedCheck {
  group: string;
  weight: number;
  result: string;
}

interface GroupPoints {
  group: string;
  earned: number;
  total: number;
  checked: number;
}

/** Group points describe the stored checks, independent of the normalized site score. */
export function groupPoints(checks: readonly WeightedCheck[]): GroupPoints[] {
  const groups = new Map<string, GroupPoints>();
  for (const check of checks) {
    let points = groups.get(check.group);
    if (!points) {
      points = { group: check.group, earned: 0, total: 0, checked: 0 };
      groups.set(check.group, points);
    }
    points.total += check.weight;
    if (check.result !== "not-checked") points.checked += 1;
    if (check.result === "pass") points.earned += check.weight;
  }
  return [...groups.values()];
}
