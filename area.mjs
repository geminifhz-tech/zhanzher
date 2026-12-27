import { withStudy } from './qianyu.mjs';
import { withMcp } from './providers.mjs';
import { singleFlight, reserve } from './quota.mjs';

const toolName = 'amap_gapi_month_hour_aoi_flow_insight';
const hours = Array.from({ length: 24 }, (_, i) => i).join(',');
const day = 86400000;

// Regeocoding may also return nearby AOIs. Only consider containing public visitor areas.
export function visitorAreas(aois) {
  return (Array.isArray(aois) ? aois : [])
    .filter(
      (a) =>
        a &&
        /^[A-Za-z0-9_-]{4,40}$/.test(a.id) &&
        (a.distance === 0 || a.distance === '0' || /^0\.0+$/.test(a.distance)) &&
        /^(11|1401|0801)/.test(a.type) &&
        typeof a.name === 'string' &&
        a.name.trim() &&
        !/住宅|宿舍|小区|学校|医院|停车|厕所|售票|公寓/.test(a.name),
    )
    .slice(0, 4)
    .map((a) => ({ id: a.id, name: a.name.replace(/[\p{Cc}<>]/gu, '').slice(0, 46) }));
}

// The authenticated gateway returns an unordered data.query object keyed by
// hour. Some low-volume hours have a note about demographic suppression.
// Use only the explicitly requested UV value. Never turn missing data into zero.
export function readCurve(raw, request) {
  const query = raw?.data?.query;
  if (
    raw?.code !== 0 ||
    !query ||
    typeof query !== 'object' ||
    Array.isArray(query) ||
    Object.keys(query).length !== 24
  )
    throw Error('分时客流不完整');
  for (const obj of [raw, raw.data, ...Object.values(query)]) {
    for (const key of ['aoiId', 'dayType', 'ds'])
      if (obj?.[key] != null && String(obj[key]) !== request[key]) throw Error('样本范围不符');
  }
  return Array.from({ length: 24 }, (_, hour) => {
    const n = query[hour]?.uv;
    if (!Number.isFinite(n) || n < 0) throw Error('分时指标无效');
    return n;
  });
}
function monthAt(now, lag) {
  const date = new Date(now + 8 * 3600000);
  // The newest month becomes queryable on the sixth, China Standard Time.
  const offset = Math.max(lag, date.getUTCDate() < 6 ? 2 : 1);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - offset);
  return date.toISOString().slice(0, 7).replace('-', '');
}
const gateway = 'https://yt-gateway.amap.com/mcp/wendian';
function connection(env, net) {
  const token = env.YUNRUI_API_KEY;
  if (
    env.YUNRUI_SCOPE !== 'internal' ||
    env.YUNRUI_MCP_URL !== gateway ||
    typeof token !== 'string' ||
    !/^[\w.~+/=-]{20,180}$/.test(token)
  )
    return null;
  return (url, opts) => {
    if (url !== gateway) throw Error('云睿网关不匹配');
    return net(url, {
      ...opts,
      redirect: 'error',
      headers: { ...opts.headers, Authorization: 'Bearer ' + token },
    });
  };
}
async function queryCurves(aoiId, ds, net) {
  return withMcp(
    gateway,
    net,
    async (tools, invoke) => {
      const schema = tools.find((t) => t.name === toolName)?.inputSchema;
      const keys = ['ds', 'aoiId', 'dayType', 'hours', 'profile'];
      if (!keys.every((k) => schema?.properties?.[k]) || schema.required?.some((k) => !keys.includes(k)))
        throw Error('未授权分时查询');
      const curve = async (dayType) => {
        const args = { ds, aoiId, dayType, hours, profile: 'uv' };
        return readCurve(await invoke(toolName, args), args);
      };
      // Both day types must be on the same scale. Never compare separately normalized areas.
      const work = await curve('weekday'),
        rest = await curve('weekend');
      const peak = Math.max(...work, ...rest);
      if (!peak || !Math.max(...work) || !Math.max(...rest)) throw Error('缺少有效客流');
      const norm = (values) => values.map((n) => Math.round((100 * n) / peak));
      return { work: norm(work), rest: norm(rest) };
    },
    8500,
  );
}
export function areaService({ env = process.env, now = Date.now, net = fetch, spend = reserve } = {}) {
  const cache = new Map(),
    merge = singleFlight();
  const authorized = connection(env, net);
  let noCreditUntil = 0;
  const ttl = Number(env.YUNRUI_CACHE_HOURS || 0);
  const lag = Number(env.YUNRUI_MONTH_LAG || 1);
  const remember = (key, value, time) => {
    if (!(time > 0)) return;
    if (cache.size >= 1000) cache.delete(cache.keys().next().value);
    cache.set(key, { value, until: now() + time });
  };
  return async (areas) => {
    if (!areas.length) return { status: 'uncovered' };
    const { id, name } = areas[0];
    if (!authorized || ![1, 2, 3].includes(lag)) return { name, status: 'unconfigured' };
    const ds = monthAt(now(), lag),
      key = ds + ':' + id;
    const entry = cache.get(key);
    if (entry?.until > now()) return { ...entry.value, name };
    if (now() < noCreditUntil) return { status: 'credits', name };
    const data = await merge(key, async () => {
      // Count usage, without imposing a project-level points cap on the contest deployment.
      const cap = (value) => (value == null || value === '' ? Number.MAX_SAFE_INTEGER : Number(value));
      const daily = cap(env.YUNRUI_DAY_CALLS),
        monthly = cap(env.YUNRUI_MONTH_CALLS);
      if (!spend('flow', 2, daily, monthly)) return { status: 'limited' };
      try {
        const curves = await queryCurves(id, ds, authorized);
        const value = { status: 'ok', provider: 'yunrui', month: ds, ...curves };
        // Opt-in only, for a deployment whose terms allow reuse of the normalized series.
        remember(key, value, Math.min(ttl * 3600000, 7 * day));
        return value;
      } catch (error) {
        // A rejected account affects every AOI. Retry automatically on a later visit.
        if (error?.rpcCode === -32003) {
          noCreditUntil = now() + 30000;
          return { status: 'credits' };
        }
        const value = { status: 'unavailable' };
        remember(key, value, 30000);
        return value;
      }
    });
    return { ...data, name };
  };
}
let service;
export async function lookupArea(areas) {
  const result = await (service ??= areaService())(areas);
  return withStudy(result, areas[0], Date.now(), process.env.YUNRUI_SCOPE);
}
