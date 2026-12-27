import { signed, wrap } from './geometry.mjs';

// Mainland China only. Always use civil time UTC+08, including on a travelling phone.
const rad = Math.PI / 180,
  minute = 60000,
  day = 86400000,
  zone = 8 * 3600000;
export const lights = ['日间', '阴天柔光', '金色低阳', '日出', '日落', '傍晚蓝调', '夜景'];
export const lowSun = (kind) => ['金色低阳', '日出', '日落'].includes(kind);
export const timeString = (t) =>
  [Math.floor(t / 60), t % 60].map((n) => String(n).padStart(2, '0')).join(':');
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const atMidnight = (date) => Date.parse(date + 'T00:00:00+08:00');
export function chinaDates(now = Date.now(), count = 4) {
  return Array.from({ length: count }, (_, j) => iso(now + zone + j * day));
}
export const dayLabel = (date, now = Date.now()) => {
  const d = chinaDates(now);
  const stamp = new Date(date + 'T00:00:00Z');
  return (
    (date === d[0] ? '今天' : date === d[1] ? '明天' : stamp.getUTCMonth() + 1 + '/' + stamp.getUTCDate()) +
    ' 周' +
    '日一二三四五六'[stamp.getUTCDay()]
  );
};
// NOAA General Solar Position Calculations. Positive east longitude. No terrain correction.
function solarDay([lng, lat], date) {
  const year = Number(date.slice(0, 4));
  const yearStart = Date.UTC(year, 0, 1);
  const daysInYear = (Date.UTC(year + 1, 0, 1) - yearStart) / day;
  const d = (atMidnight(date) + zone - yearStart) / day;
  const { sin, cos, PI, asin, atan2 } = Math;
  const phi = lat * rad;
  return (t) => {
    const a = ((2 * PI) / daysInYear) * (d + t / 1440 - 0.5);
    const e =
      229.18 *
      (0.000075 + 0.001868 * cos(a) - 0.032077 * sin(a) - 0.014615 * cos(2 * a) - 0.040849 * sin(2 * a));
    const dec =
      0.006918 -
      0.399912 * cos(a) +
      0.070257 * sin(a) -
      0.006758 * cos(2 * a) +
      0.000907 * sin(2 * a) -
      0.002697 * cos(3 * a) +
      0.00148 * sin(3 * a);
    const hour = ((t + e + 4 * lng - 480 - 720) / 4) * rad;
    const altitude = asin(sin(phi) * sin(dec) + cos(phi) * cos(dec) * cos(hour)) / rad;
    const azimuth = wrap(atan2(sin(hour), cos(hour) * sin(phi) - Math.tan(dec) * cos(phi)) / rad + 180);
    return { altitude, azimuth, am: hour < 0 };
  };
}
export const sunAt = (pos, date, t) => solarDay(pos, date)(t);
export function solarEvents(pos, date) {
  const solar = solarDay(pos, date);
  function horizon(lo, hi, rising) {
    if (solar(lo).altitude > -0.833 === solar(hi).altitude > -0.833) return null;
    for (let j = 0; j < 13; j++) {
      const mid = (lo + hi) / 2;
      if (solar(mid).altitude > -0.833 === rising) hi = mid;
      else lo = mid;
    }
    return Math.round((lo + hi) / 2);
  }
  const noon = 720 - (pos[0] - 120) * 4;
  const rise = horizon(0, noon, true),
    set = horizon(noon, 1440, false);
  return {
    rise,
    set,
    riseAz: rise === null ? null : Math.round(solar(rise).azimuth),
    setAz: set === null ? null : Math.round(solar(set).azimuth),
  };
}
export function opening(hours) {
  if (!hours) return null;
  if (/24小时|全天开放/.test(hours)) return [[0, 1440]];
  if (/暂停营业|全天不开放|今日闭园|今日闭馆/.test(hours)) return [];
  if (/[周星期节假日]/.test(hours)) return null;
  const ranges = [...hours.matchAll(/(\d{1,2}):(\d{2})\s*[-~至—–]\s*(\d{1,2}):(\d{2})/g)].flatMap(
    ([, h, m, k, n]) => {
      const a = Number(h) * 60 + Number(m),
        b = Number(k) * 60 + Number(n);
      if (a >= 1440 || b > 1440 || m >= 60 || n >= 60 || a === b) return [];
      return b > a
        ? [[a, b]]
        : [
            [a, 1440],
            [0, b],
          ];
    },
  );
  return ranges.length ? ranges : null;
}
export const lensFits = (sun, yaw, fov) =>
  Number.isFinite(yaw) && Math.abs(signed(sun.azimuth - yaw)) <= Math.min(85, Math.max(20, fov || 55)) / 2;
export function inLight(kind, sun) {
  const { altitude: h, am } = sun;
  switch (kind) {
    case '日间':
    case '阴天柔光':
      return h >= 14;
    case '日出':
    case '日落':
    case '金色低阳':
      return h >= -0.5 && h <= 7 && (kind === '金色低阳' || (kind === '日出') === am);
    case '傍晚蓝调':
      return !am && h >= -7 && h <= -2;
    case '夜景':
      return !am && h <= -8;
    default:
      return false;
  }
}
function skyFor(kind, fc) {
  if (!fc) return '';
  if (kind === '夜景') return fc.night || '';
  if (kind === '傍晚蓝调') return [...new Set([fc.day, fc.night].filter(Boolean))].join('转');
  return fc.day || '';
}
function weatherGrade(kind, sky, inFrame) {
  if (!sky) return { grade: 1, hint: '暂无对应预报，需复核天气' };
  if (/雨|雪|雷|沙|霾|雾|冰雹|风暴/.test(sky)) return { grade: -1, hint: '有降水或能见度风险' };
  if ((lowSun(kind) || inFrame) && /阴/.test(sky))
    return { grade: -1, hint: '阴天难拍出清晰低阳或太阳圆盘' };
  if (kind === '阴天柔光' && !/阴|多云/.test(sky)) return { grade: -1, hint: '晴天难还原原图的阴天柔光' };
  if (/多云/.test(sky) && (lowSun(kind) || inFrame)) return { grade: 1, hint: '多云可能遮住太阳' };
  if (kind === '傍晚蓝调' && /阴/.test(sky)) return { grade: 1, hint: '阴天蓝调可能偏灰' };
  return { grade: 2, hint: '' };
}
function quality(kind, sun, yaw, inFrame) {
  const alt = sun.altitude,
    diff = Number.isFinite(yaw) ? Math.abs(signed(sun.azimuth - yaw)) : 90;
  if (lowSun(kind)) return Math.abs(alt - 3) / 3 + (inFrame ? diff / 36 : 0);
  if (kind === '傍晚蓝调') return Math.abs(alt + 4.5) / 2;
  if (kind === '夜景') return Math.abs(alt + 15) / 22;
  if (kind === '阴天柔光') return Math.abs(alt - 34) / 35;
  return Math.abs(alt - 26) / 19 + (diff < 35 && !inFrame ? 0.5 : 0);
}
function reason(skips) {
  const labels = {
    light: '这一天没有对应的光线窗口',
    direction: '太阳与镜头朝向不符，无法让太阳入镜',
    closed: '合适的光线在开放时段外',
    past: '已过可出发时间，请换一天',
    weather: '天气不利于还原这种光线',
  };
  return labels[skips] || '暂时没有匹配时段';
}
// Compare the actual difference, not which side of a bucket edge a reading falls on.
// Prefer the better light (or earlier day) when options are within four index points.
export const minFlowDrop = 5;
const cost = (s) => s?.crowd?.index ?? (Number.isFinite(s?.crowd?.level) ? s.crowd.level * 5 : null);
const byLight = (a, b) => b.grade - a.grade || a.tier - b.tier || a.loss - b.loss || a.start - b.start;
function quieter(sorted, slot) {
  const original = sorted[0];
  if (!original) return;
  const base = slot(original),
    value = cost(base);
  if (!Number.isFinite(value)) return original;
  const choices = sorted.filter((item) => {
    const current = slot(item),
      n = cost(current);
    return (
      current.grade === base.grade &&
      current.tier === base.tier &&
      Number.isFinite(n) &&
      value - n >= minFlowDrop
    );
  });
  if (!choices.length) return original;
  const low = Math.min(...choices.map((item) => cost(slot(item))));
  return choices.find((item) => cost(slot(item)) - low < minFlowDrop);
}
export function photoDay({
  point,
  date,
  kind,
  now = Date.now(),
  walk = 0,
  setup = 10,
  forecast,
  avoid = true,
  sunInFrame = false,
  crowdAt = () => null,
}) {
  const solar = solarDay(point.pos, date);
  const times = solarEvents(point.pos, date),
    base = atMidnight(date);
  const fc = forecast?.days?.find((x) => x.date === date);
  const sky = skyFor(kind, fc);
  const filterSun = sunInFrame && (lowSun(kind) || kind === '日间');
  const weather = weatherGrade(kind, sky, filterSun);
  const today = chinaDates(now, 1)[0] === date;
  const hours = today ? opening(point.hours) : null;
  const needLens = filterSun && Number.isFinite(point.yaw);
  const duration = kind === '傍晚蓝调' ? 10 : lowSun(kind) ? 15 : 30;
  const offsets = [0, duration / 2, duration];
  const candidates = [];
  let stage = 0;
  for (let t = 180; t + duration <= 1320; t += 5) {
    const samples = offsets.map((k) => solar(t + k));
    if (!samples.every((s) => inLight(kind, s))) continue;
    stage = Math.max(stage, 1);
    if (needLens && !samples.every((s) => lensFits(s, point.yaw, point.fov))) continue;
    stage = Math.max(stage, 2);
    if (hours && !hours.some(([a, b]) => a <= t - setup && b >= t + duration)) continue;
    stage = Math.max(stage, 3);
    const leave = t - setup - Math.ceil(walk);
    if (base + leave * minute < now) continue;
    stage = Math.max(stage, 4);
    if (weather.grade < 0) continue;
    const mid = samples[1],
      loss = quality(kind, mid, point.yaw, needLens);
    const crowd = crowdAt(point.pos, date, t, t + duration);
    candidates.push({
      start: t,
      end: t + duration,
      leave,
      arrive: t - setup,
      mid,
      loss,
      tier: Math.floor(loss * 1.5),
      grade: weather.grade,
      crowd,
    });
  }
  candidates.sort(byLight);
  const standard = candidates[0];
  const best = avoid ? quieter(candidates, (s) => s) : standard;
  const other = best && candidates.find((c) => c.end <= best.start || c.start >= best.end);
  return {
    date,
    kind,
    times,
    standard,
    best,
    other,
    sky,
    weather,
    checked: !!hours,
    directed: needLens,
    unchecked: filterSun && !needLens,
    reason: best
      ? ''
      : !lights.includes(kind)
        ? '请先确认照片光线'
        : stage === 4
          ? weather.hint
          : reason(['light', 'direction', 'closed', 'past'][stage]),
  };
}
export function planDays(opts) {
  const now = opts.now ?? Date.now();
  const dates = chinaDates(now);
  const days = dates.map((date) => photoDay({ ...opts, date, now }));
  const valid = days.filter((d) => d.best);
  valid.sort(
    (a, b) => b.best.grade - a.best.grade || a.best.tier - b.best.tier || a.date.localeCompare(b.date),
  );
  const first = opts.avoid === false ? valid[0] : quieter(valid, (d) => d.best);
  return { days, first };
}
