import { meters, world, lnglat } from './markers.mjs';

const deg = Math.PI / 180;
export const wrap = (n) => ((n % 360) + 360) % 360;
export const signed = (n) => wrap(n + 180) - 180;
export const heading = (a) =>
  ['北', '东北', '东', '东南', '南', '西南', '西', '西北'][Math.round(wrap(a) / 45) % 8];
// Center a complete reference inside the portrait finder. The shutter uses the
// very same rectangle and only copies live pixels, never the overlay.
export function referenceBox(width, height, rw, rh) {
  const scale = Math.min(width / rw, height / rh);
  const w = Math.round(rw * scale),
    h = Math.round(rh * scale);
  return { x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), w, h };
}
export function bearing(a, b) {
  const u = a[1] * deg,
    v = b[1] * deg,
    d = (b[0] - a[0]) * deg;
  return wrap(
    Math.atan2(
      Math.sin(d) * Math.cos(v),
      Math.cos(u) * Math.sin(v) - Math.sin(u) * Math.cos(v) * Math.cos(d),
    ) / deg,
  );
}
export function project(p, yaw, d) {
  const a = yaw * deg;
  return [p[0] + (d * Math.sin(a)) / (111195 * Math.cos(p[1] * deg)), p[1] + (d * Math.cos(a)) / 111195];
}
// Pinhole horizontal projection. Focal length, crop and panorama are unknown.
// Evaluate several plausible angles and retain a ranking, never a probability.
function offset(x, fov) {
  return Math.atan((x / 50 - 1) * Math.tan((fov * deg) / 2)) / deg;
}
export function inferView(origin, points) {
  const [a, b] = [...points].sort((l, r) => l.x - r.x);
  const first = bearing(origin, a.pos);
  if (!b || Math.abs(b.x - a.x) < 4 || meters(a.pos, b.pos) < 55)
    return { fit: 'single', yaw: wrap(first - offset(a.x, 57)), fov: 57, gap: 0, loss: 0 };
  const gap = signed(bearing(origin, b.pos) - first);
  let best;
  for (let fov = 25; fov <= 85; fov += 2) {
    const left = offset(a.x, fov),
      right = offset(b.x, fov);
    const error = gap - (right - left);
    const loss = Math.abs(error) + Math.abs(55 - fov) * 0.085;
    if (!best || loss < best.loss) {
      best = {
        fit: gap <= 0 ? 'reversed' : Math.abs(error) > 9 ? 'wide' : 'pair',
        yaw: wrap(first - left + error / 2),
        fov,
        gap,
        loss,
      };
    }
  }
  return best;
}
// A name match identifies the subject, never the camera. Avoid choosing the first
// vaguely related business, a park gate, or a branch of a long landmark by default.
const canonical = (s) =>
  String(s || '')
    .normalize('NFKC')
    .replace(/[-·\s()]/g, '')
    .toLowerCase();
export function needsChoice(name, city, hits) {
  if (!hits?.length || !city?.trim()) return true;
  const local = (v) => canonical(v).replace(/市$/, '');
  if (!local(hits[0].city) || local(city) !== local(hits[0].city)) return true;
  const word = canonical(name);
  if (/^(?:万里)?长城$|^(西湖|古城|钟楼|鼓楼|人民广场|中心公园|老街|大桥|黄河|长江)$/.test(word))
    return true;
  const same = (s) => canonical(s).replace(/公园(?=.+)/, '') === word;
  if (canonical(hits[0].name) !== word && !same(hits[0].name)) return true;
  return hits.slice(1).some((p) => canonical(p.name) === word || same(p.name));
}
export const closedSite = (p) =>
  /暂停(对外)?(开放|营业|接待)|停止(开放|营业)|临时(关闭|闭馆)|闭园|停业|已关闭|不(对外)?开放|已拆除|施工中|内部专用|禁止进入/.test(
    (p.name || '') + ' ' + (p.hours || ''),
  );
export function shootingHints(landmark, results) {
  return (results || []).filter(
    (p) =>
      p.id !== landmark.id &&
      p.city === landmark.city &&
      /打卡点|摄影点|拍摄点|取景点/.test(p.name) &&
      canonical(p.name)
        .replace(/公园(?=.+)/, '')
        .includes(canonical(landmark.name).replace(/公园(?=.+)/, '')) &&
      meters(landmark.pos, p.pos) < 1500,
  );
}
export function rankViews(landmarks, candidates, scene) {
  if (!landmarks.length) return [];
  const water = /滨|湾|沿江|外滩|江畔|河畔|滨海|堤|江边|海岸|湖畔|码头|岸线/;
  const sceneFit = {
    滨水: water,
    城市: /观景|广场|平台|绿地|步道/,
    公园: /公园|绿地|园林/,
    街景: /街|广场|步行|里弄|坊/,
    山景: /山|峰|观景|台|顶/,
  }[scene];
  const ranked = [];
  for (const place of candidates) {
    if (closedSite(place)) continue;
    if (
      /隧道|地下|通道|水族馆|停车|售票|入口|出口|站房|博物馆|观光厅|展览厅|码头站|游船|大厅|酒店|俱乐部|电影院|剧院|酒吧|餐厅|桥面|高架|卫生间|商店/.test(
        place.name,
      )
    )
      continue;
    const distance = meters(place.pos, landmarks[0].pos);
    const photoSpot = landmarks.length === 1 && shootingHints(landmarks[0], [place]).length > 0;
    if (
      landmarks.some((l) => (l.id && place.id === l.id) || meters(place.pos, l.pos) < (photoSpot ? 18 : 75))
    )
      continue;
    const optical = inferView(place.pos, landmarks);
    if (optical.fit === 'reversed' || optical.gap > 90) continue;
    const matches = sceneFit?.test(place.name);
    const likelyPublic = /公园|广场|绿地|观景|步道|平台|滨江|外滩|街区|步行街|景观大道|观景道|栈道/.test(
      place.name,
    );
    const far = scene === '滨水' || scene === '山景';
    const local = optical.fit === 'single' && !far;
    if (local && distance > 1500 && !photoSpot) continue;
    if (
      optical.fit === 'single' &&
      !photoSpot &&
      !likelyPublic &&
      !matches &&
      !/街|岸|打卡|水|湖|湾|山|海|峰|风景/.test(place.name)
    )
      continue;
    const score =
      (photoSpot && (!far || distance >= 470) ? 72 : 0) +
      (matches ? 21 : 0) +
      (likelyPublic ? 13 : 0) +
      (place.entry ? 3 : 0) +
      (/观景台|观景平台|滨江绿地|观景步道|滨江公园/.test(place.name) ? 18 : 0) -
      (local ? Math.min(36, distance / 27) : Math.min(Math.abs(distance - (far ? 1250 : 520)) / 120, 18)) -
      (optical.fit === 'wide' ? 35 : 0) -
      Math.min(50, optical.loss * 1.5) -
      (far && distance < 470 ? 24 : 0);
    ranked.push({ ...place, ...optical, score, matches, distance });
  }
  const result = [];
  for (const c of ranked.sort((x, y) => y.score - x.score)) {
    if (result.some((s) => meters(s.pos, c.pos) < 165 || s.name === c.name)) continue;
    result.push(c);
  }
  return result;
}
export function fitPoints(points, w, h, cap = 18) {
  const px = points.map((p) => world(p, 18));
  const xs = px.map((q) => q[0]),
    ys = px.map((q) => q[1]);
  const x = Math.min(...xs),
    y = Math.min(...ys),
    dx = Math.max(...xs) - x,
    dy = Math.max(...ys) - y;
  const z =
    18 +
    Math.floor(Math.log2(Math.min(Math.max(100, w - 115) / (dx || 1), Math.max(90, h - 192) / (dy || 1))));
  const zoom = Math.max(4, Math.min(z, cap));
  return { center: lnglat([x + dx / 2, y + dy / 2 - 24 * 2 ** (18 - zoom)], 18), zoom };
}
export function clusters(pois, limit = 5, focus = null) {
  const rows = [];
  // A named, explicitly selected attraction must stay at its own coordinates even if
  // the around search omits it or a neighbouring block has many more POIs.
  for (const p of focus ? [focus, ...pois] : pois) {
    if (
      !p.pos ||
      closedSite(p) ||
      /售票|停车|洗手间|出入口|地铁站|公交站|游客中心|售卖|卫生间|地下车库|售票处/.test(p.name)
    )
      continue;
    let block = rows.find((b) => meters(p.pos, b.pos) < 400);
    if (!block) {
      block = { ...p, sites: [] };
      rows.push(block);
    }
    if (!block.sites.some((s) => s.name === p.name || meters(s.pos, p.pos) < 45)) block.sites.push(p);
  }
  const chosen = focus && rows[0]?.sites[0] === focus ? rows.shift() : null;
  rows.sort((a, b) => b.sites.length - a.sites.length);
  if (chosen) rows.unshift({ ...chosen, focused: true });
  return rows.slice(0, limit);
}
