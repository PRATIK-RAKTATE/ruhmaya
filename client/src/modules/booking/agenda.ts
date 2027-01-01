/** The Monday of the week that holds `date` (YYYY-MM-DD). */
export function weekStart(date: string) {
  const value = new Date(date + 'T00:00:00Z');
  value.setUTCDate(value.getUTCDate() - (value.getUTCDay() + 6) % 7);
  return value.toISOString().slice(0, 10);
}

/** Put items that overlap side by side: each gets a lane and the number of lanes its group needs. Input is sorted by `from`. */
export function inLanes<T extends { from: number; to: number }>(items: readonly T[]) {
  const placed: (T & { lane: number; lanes: number })[] = [];
  let group: typeof placed = [];
  let ends: number[] = [];
  for (const item of items) {
    if (ends.every(end => end <= item.from)) { group = []; ends = []; }
    const free = ends.findIndex(end => end <= item.from);
    const lane = free < 0 ? ends.length : free;
    ends[lane] = item.to;
    const entry = { ...item, lane, lanes: 1 };
    group.push(entry);
    placed.push(entry);
    for (const member of group) member.lanes = ends.length;
  }
  return placed;
}
