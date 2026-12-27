import { writeFileSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';

// Single process. Persist counters only, never a query, a location, a photo or a user ID.
export function quota({ directory, now = Date.now } = {}) {
  const path = directory && join(directory, 'geo-quota.json');
  let record;
  return function reserve(group, count, daily, monthly) {
    if (!Number.isSafeInteger(daily) || !Number.isSafeInteger(monthly) || daily < 1 || monthly < 1)
      return false;
    try {
      if (!record) {
        try {
          record = path ? JSON.parse(readFileSync(path, 'utf8')) : {};
        } catch (e) {
          if (e.code !== 'ENOENT') return false;
          record = {};
        }
      }
      const today = new Date(now() + 8 * 3600000).toISOString().slice(0, 10);
      const prev = record[group];
      if (
        prev &&
        (!Number.isSafeInteger(prev.used) || !Number.isSafeInteger(prev.total) || prev.date > today)
      )
        return false;
      const used = (prev?.date === today ? prev.used : 0) + count;
      const total = (prev?.date.slice(0, 7) === today.slice(0, 7) ? prev.total : 0) + count;
      if (used > daily || total > monthly) return false;
      const next = { ...record, [group]: { date: today, used, total } };
      if (path) {
        writeFileSync(path + '.next', JSON.stringify(next), { mode: 0o600 });
        renameSync(path + '.next', path);
      }
      record = next;
      return true;
    } catch {
      return false;
    }
  };
}
export const reserve = quota({ directory: process.env.STATE_DIRECTORY });

// Coalesce only identical in-flight calls. No completed Web Service response is stored.
export function singleFlight() {
  const current = new Map();
  return (key, compute) => {
    if (!current.has(key))
      current.set(
        key,
        Promise.resolve()
          .then(compute)
          .finally(() => current.delete(key)),
      );
    return current.get(key);
  };
}

// Bound bursts of different requests from quick successive selections. An ordinary
// two-landmark search can dispatch the two names and two surroundings requests at once.
export function pace({ limit = 4, interval = 1100, maxWait = 2400, now = Date.now } = {}) {
  const queue = [];
  return (count) => {
    const t = now();
    while (queue.length && queue[0] + interval <= t) queue.shift();
    if (count < 1 || count > limit) return -1;
    const last = queue.at(-1) ?? t;
    const target = Math.max(t, last, (queue[queue.length + count - limit - 1] ?? -Infinity) + interval);
    if (target - t > maxWait) return -1;
    for (let j = 0; j < count; j++) queue.push(target);
    return target - t;
  };
}
