import { meters } from './markers.mjs';

// Reproducible, fictional fixtures for the UI and daylight tests. No vendor exports.
const source = '模拟数据 · 四区对比使用程序生成的曲线，不能据此判断实际客流。';
const demoCurve = (peak, scale) =>
  Array.from({ length: 24 }, (_, h) => Math.round(scale * Math.max(0.03, 1 - Math.abs(h - peak) / 12)));
export const regions = [
  {
    id: 'bund',
    short: '外滩',
    name: '外滩 · 陈毅广场',
    keyword: '外滩-陈毅广场',
    pos: [121.4904, 31.239],
    adcode: '310101',
    spots: 10,
    scenic: 8,
    station: '南京东路',
    minutes: 5,
    subject: '浦东天际线、沿江人像',
    work: demoCurve(16, 85),
    rest: demoCurve(17, 100),
  },
  {
    id: 'north',
    short: '北外滩',
    name: '北外滩滨江绿地',
    keyword: '北外滩滨江绿地',
    pos: [121.4994, 31.2475],
    adcode: '310109',
    spots: 15,
    scenic: 9,
    station: '国际客运中心',
    minutes: 6,
    subject: '江岸步道、远景人像',
    work: demoCurve(12, 80),
    rest: demoCurve(13, 92),
  },
  {
    id: 'east',
    short: '陆家嘴',
    name: '陆家嘴 · 滨江公园',
    keyword: '滨江公园',
    pos: [121.4966, 31.2362],
    adcode: '310115',
    spots: 20,
    scenic: 10,
    station: '陆家嘴',
    minutes: 7,
    subject: '外滩建筑群、对岸落日',
    work: demoCurve(18, 75),
    rest: demoCurve(19, 84),
  },
  {
    id: 'yuan',
    short: '外滩源',
    name: '外滩源 · 圆明园路',
    keyword: '圆明园路步行街',
    pos: [121.4882, 31.2416],
    adcode: '310101',
    spots: 25,
    scenic: 11,
    station: '南京东路',
    minutes: 8,
    subject: '历史立面、街巷光影',
    work: demoCurve(15, 70),
    rest: demoCurve(16, 76),
  },
].map((r) => ({
  ...r,
  source,
  city: '上海市',
  district: r.adcode === '310101' ? '黄浦区' : r.adcode === '310109' ? '虹口区' : '浦东新区',
}));
export function regionFor(pos) {
  if (!Array.isArray(pos)) return null;
  const found = regions
    .map((row) => ({ row, distance: meters(row.pos, pos) }))
    .filter((x) => x.distance <= 400);
  return found.sort((a, b) => a.distance - b.distance)[0]?.row ?? null;
}
export const weekend = (date) => [0, 6].includes(new Date(date + 'T12:00:00Z').getUTCDay());
export const series = (r, date) => (weekend(date) ? r.rest : r.work);
export const volume = (n) =>
  n >= 80 ? '很高' : n >= 60 ? '较高' : n >= 40 ? '中等' : n >= 20 ? '较低' : '很低';
// A monthly AOI curve is relative to itself. Never mix it into the four-area comparison.
function completeProfile(result) {
  return (
    typeof result?.name === 'string' &&
    !!result.name.trim() &&
    typeof result.month === 'string' &&
    /^20\d{2}(0[1-9]|1[0-2])$/.test(result.month) &&
    [result.work, result.rest].every(
      (row) =>
        Array.isArray(row) &&
        row.length === 24 &&
        row.every((n) => Number.isInteger(n) && n >= 0 && n <= 100) &&
        Math.max(...row) > 0,
    ) &&
    Math.max(...result.work, ...result.rest) === 100
  );
}
export function monthlyProfile(result) {
  if (result?.status !== 'ok' || result.provider !== 'yunrui' || !completeProfile(result)) return null;
  return {
    ...result,
    short: result.name,
    monthly: true,
    source:
      '高德云睿 · ' +
      result.month.slice(0, 4) +
      ' 年 ' +
      Number(result.month.slice(4)) +
      ' 月 · ' +
      result.name +
      ' 范围内的月均分时客流。以本区域工作日、周末的共同峰值为 100，仅供区域内比较。未单独考虑法定假期，不能反映现场人数。',
  };
}
function studyProfile(result) {
  if (
    result?.status !== 'study' ||
    result.provider !== 'qianyu' ||
    !completeProfile(result) ||
    !Number.isSafeInteger(result.grids) ||
    result.grids <= 0 ||
    !['workHoliday', 'weekdays'].includes(result.dayGroups)
  )
    return null;
  const grouping =
    result.dayGroups === 'workHoliday'
      ? '周末用节假日样本近似，调休与活动会影响现场。'
      : '工作日按周一至五，周末按周六和周日。';
  return {
    ...result,
    short: result.name,
    monthly: true,
    source:
      '高德千舆 · ' +
      result.month.slice(0, 4) +
      ' 年 ' +
      Number(result.month.slice(4)) +
      ' 月 · ' +
      result.name +
      ' 范围内 ' +
      result.grids +
      ' 个网格分时均值之和。' +
      grouping +
      '仅在该景区内比较，网格汇总和云睿的到访统计可能给出不同建议。',
  };
}
export function sampleFor(pos, now = Date.now()) {
  // Only use the demo curves during the sample window.
  return now < Date.parse('2027-02-24T00:00:00+08:00') ? regionFor(pos) : null;
}
// Every public viewpoint follows the same lookup, even if the Shanghai study covers it.
export function pickProfile(result, pos, now) {
  return monthlyProfile(result) ?? studyProfile(result) ?? sampleFor(pos, now);
}
export function flowMessage(status) {
  return (
    {
      unconfigured: '分时客流尚未接通',
      uncovered: '机位不在已识别的游览区内',
      credits: '云睿分时客流额度不足',
      limited: '本次客流查询受限',
      unavailable: '暂时未取得完整客流',
      unverified: '未能核对分时数据',
      offline: '暂时无法查询客流',
    }[status] || '暂时没有分时客流'
  );
}
export function crowdNote(r, date) {
  if (r?.provider === 'qianyu') {
    const type = weekend(date) ? (r.dayGroups === 'workHoliday' ? '周末按节假日近似' : '周末') : '工作日';
    return '高德千舆 · ' + r.month.slice(0, 4) + '.' + r.month.slice(4) + ' · ' + type + ' · 景区网格';
  }
  if (r?.monthly)
    return (
      r.short +
      ' · ' +
      (weekend(date) ? '周末' : '周一至五') +
      ' · 云睿 ' +
      r.month.slice(0, 4) +
      '.' +
      r.month.slice(4) +
      ' 客流'
    );
  return r ? r.short + ' · ' + (weekend(date) ? '周末' : '工作日') + ' · 模拟客流' : '暂无本地分时样本';
}
export function crowdAt(pos, date, start, end) {
  return crowdIn(regionFor(pos), date, start, end);
}
export function crowdIn(region, date, start, end) {
  if (!region || start < 0 || end > 1440 || end <= start) return null;
  // For an interval spanning hours use the busier bucket. No interpolation to fictitious minutes.
  const bins = series(region, date).slice(Math.floor(start / 60), Math.ceil(end / 60));
  if (!bins.length || !bins.every(Number.isFinite)) return null;
  const index = Math.max(...bins);
  return {
    index,
    level: Math.floor(index / 5),
    region,
    label: crowdNote(region, date) + ' ' + volume(index) + '（指数 ' + index + '）',
  };
}
