import { existsSync, readFileSync } from 'node:fs';
// Optional authorized, area-level summaries. No records are distributed with the source.
const local = new URL('./private/studies.json', import.meta.url);
const studies = new Map(existsSync(local) ? JSON.parse(readFileSync(local, 'utf8')) : []);
export function withStudy(result, area, now, scope, source = studies) {
  if (scope !== 'internal' || !area || !['credits', 'unavailable', 'limited'].includes(result.status))
    return result;
  const record = source.get(area.id);
  if (
    !record ||
    !Number.isFinite(record.from) ||
    !Number.isFinite(record.until) ||
    ![record.work, record.rest].every(
      (row) =>
        Array.isArray(row) &&
        row.length === 24 &&
        row.every((x) => Number.isInteger(x) && x >= 0 && x <= 100),
    ) ||
    area.name !== record.name ||
    result.name !== record.name ||
    now < record.from ||
    now >= record.until
  )
    return result;
  const { name, month, work, rest, dayGroups, grids } = record;
  return {
    status: 'study',
    provider: 'qianyu',
    reason: result.status,
    name,
    month,
    work,
    rest,
    dayGroups,
    grids,
  };
}
