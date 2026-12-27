import { places, world, lnglat, offset, meters, sampleOrigin } from './markers.mjs';
import { $, icon, button, image, toast, clamp, safe } from './ui.mjs';
import { fitPoints, project, wrap } from './geometry.mjs';
let key,
  map,
  center,
  zoom = 15,
  mode = 'embed',
  last,
  raw = false,
  dragState = null,
  loadEpoch = 0;
let active = places[0],
  detail = false,
  list = places,
  origin = sampleOrigin,
  mock = true,
  walkPath = null;
let analysis = null,
  beforePlan = null,
  tilt = false,
  capable = false;
let applying = false,
  flatMap,
  tiltedMap,
  loadingTilt = false,
  awaitingSDK = true;
const stage = () => $('#mapWrap');
const pinLayer = () => $('#pins');
// Keep the northernmost thumbnail below the filters and the starting dot above the map credits.
function sampleCenter() {
  const base = [121.50185, 31.251];
  const bar = $('#top');
  const half = stage().clientHeight / 2;
  const north = Math.min(...places.map((p) => offset(p.pos, base, zoom)[1]));
  const clearance = bar.offsetTop + bar.offsetHeight + 112 - (half + north);
  const room = half - offset(sampleOrigin, base, zoom)[1] - 36;
  const shift = Math.max(0, Math.min(clearance, room));
  if (!shift) return base;
  const [x, y] = world(base, zoom);
  return lnglat([x, y - shift], zoom);
}
const viewURL = (pos, z) =>
  'https://www.amap.com/ssr/embed/view?lng=' +
  pos[0].toFixed(6) +
  '&lat=' +
  pos[1].toFixed(6) +
  '&zoom=' +
  z +
  '&platform=pc&src=zhanzher';
const screenPos = (p) => {
  const [dx, dy] = offset(p, center, zoom);
  if (mode === 'sdk' && map) {
    try {
      const pt = map.lngLatToContainer(new AMap.LngLat(p[0], p[1]));
      if (Number.isFinite(pt.x) && Number.isFinite(pt.y)) return [pt.x, pt.y];
    } catch {}
  }
  return [stage().clientWidth / 2 + dx, stage().clientHeight / 2 + dy];
};
const attach = (cls, x, y, inner) =>
  '<div class="' + cls + '" style="left:' + x + 'px;top:' + y + 'px">' + inner + '</div>';
function planPins() {
  const { point, points, landmarks = [], street, walk } = analysis;
  const xy = (p) => screenPos(p).map((n) => Math.round(n));
  const path = (pts) => pts.map((p) => xy(p).join(',')).join(' ');
  const line = (pts, color, width, dash = '') =>
    '<polyline points="' +
    path(pts) +
    '" stroke="' +
    color +
    '" stroke-width="' +
    width +
    '" stroke-dasharray="' +
    dash +
    '" stroke-linecap="round" stroke-linejoin="round" fill="none"/>';
  let svg = '',
    out = '';
  if (walk) {
    const pts = walk.path;
    if (pts.length > 1) svg = line(pts, 'white', 8) + line(pts, '#0874ff', 5);
    out += attach('walkOrigin', ...xy(walk.from), '起') + attach('walkEnd', ...xy(walk.to), '到');
    if (meters(walk.to, point.pos) > 45) svg += line([walk.to, point.pos], '#697586', 2, '3 6');
  } else if (!street) {
    const range = Math.max(80, Math.min(3200, point.distance * 0.77)),
      half = point.fov * 0.5;
    const edge = Array.from({ length: 13 }, (_, j) =>
      project(point.pos, point.yaw - half + (2 * half * j) / 12, range),
    );
    svg +=
      '<polygon points="' +
      path([point.pos, ...edge]) +
      '" fill="#176afa" fill-opacity=".17" stroke="#317fff" stroke-opacity=".55" stroke-width="1.5"/>';
    svg += line([point.pos, project(point.pos, point.yaw, range)], '#1966f5', 2, '6 5');
    landmarks.forEach((l, j) => {
      svg += line([point.pos, l.pos], '#ee842e', 1.8, '4 4');
      const [x, y] = xy(l.pos);
      const shift = clamp(x, 69, stage().clientWidth - 69) - x;
      out += attach(
        'knownPoint kp' + j,
        x,
        y,
        '<span style="margin-left:' +
          shift +
          'px">' +
          safe(l.name.slice(0, 11)) +
          '</span>' +
          icon('Landmark', 16),
      );
    });
  } else {
    for (const spot of point.sites) {
      out += attach('siteDot', ...xy(spot.pos), '');
    }
    const ring = Array.from({ length: 48 }, (_, k) => project(point.pos, k * 7.5, 400));
    svg +=
      '<polygon points="' +
      path(ring) +
      '" fill="#1178fa" fill-opacity=".11" stroke="#237aff" stroke-width="1.6" stroke-dasharray="5 4"/>';
  }
  const occupied = [];
  if (!walk)
    for (const [j, c] of [...points.entries()].sort(
      (a, b) => Number(b[1] === point) - Number(a[1] === point),
    )) {
      const [x, y] = xy(c.pos);
      if (
        c !== point &&
        (x < 18 || x > stage().clientWidth - 18 || y < 80 || y > stage().clientHeight - 24)
      )
        continue;
      let px = x,
        py = y;
      const overlaps = (x, y) => occupied.some(([u, v]) => Math.abs(u - x) < 45 && Math.abs(v - y) < 39);
      if (c !== point && overlaps(px, py)) {
        if (!analysis.featured) continue;
        const offsets = [
          [-22, 0],
          [22, 0],
          [0, 23],
          [0, -23],
          [-40, 0],
          [40, 0],
          [0, 40],
          [0, -40],
        ];
        const alt = offsets.find(
          ([dx, dy]) =>
            x + dx > 16 &&
            x + dx < stage().clientWidth - 17 &&
            y + dy > 80 &&
            y + dy < stage().clientHeight - 20 &&
            !overlaps(x + dx, y + dy),
        );
        if (!alt) continue;
        px += alt[0];
        py += alt[1];
        svg +=
          '<path d="M' +
          x +
          ' ' +
          y +
          'L' +
          px +
          ' ' +
          py +
          '" stroke="#176afa" stroke-width="2"/><circle cx="' +
          x +
          '" cy="' +
          y +
          '" r="3" fill="#176afa"/>';
      }
      occupied.push([px, c === point ? py - 24 : py]);
      out += attach(
        'possibility ' + (c === point ? 'picked' : ''),
        px,
        py,
        button(
          'sp:pick:' + j,
          (c === point ? icon(street ? 'MapPin' : 'Camera', 18) : '') + String(j + 1),
          '',
          '选择' + safe(c.name),
        ),
      );
    }
  return '<svg class="path" width="100%" height="100%">' + svg + '</svg>' + out;
}
function placePins() {
  const pane = pinLayer(),
    w = stage().clientWidth,
    h = stage().clientHeight;
  if (raw || !w || !h) {
    pane.replaceChildren();
    return;
  }
  if (analysis) {
    pane.innerHTML = planPins();
    return;
  }
  if (detail) {
    // Illustrate relative positions around the sample pin, not surveyed GPS points.
    const river = active.id === 'river';
    const dx = river ? 16 : -Math.min(36, w * 0.1),
      dy = (river ? 1 : -1) * Math.min(23, h * 0.09);
    const cx = w / 2,
      cy = h / 2 - (river ? 12 : 0);
    const x = cx + dx,
      y = cy - dy,
      target = [cx - dx, cy + dy];
    const angle = (Math.atan2(target[1] - y, target[0] - x) * 180) / Math.PI;
    const ray = Math.hypot(dx, dy) * 2 + 38;
    pane.innerHTML =
      '<svg class="path" aria-hidden="true" width="100%" height="100%"><g transform="translate(' +
      x +
      ',' +
      y +
      ') rotate(' +
      angle +
      ')">' +
      '<path d="M0 0L' +
      ray +
      ' -30v60Z" fill="#287aff" opacity=".19"/>' +
      '<path d="M0 0H' +
      ray +
      '" stroke="#fff" stroke-width="3"/><path d="M0 0H' +
      ray +
      '" stroke="#256fe8" stroke-width="1.7" stroke-dasharray="4 5"/></g></svg>' +
      attach('station camera ' + (river ? 'right' : 'left'), x, y, icon('Camera', 16) + '<b>摄影师</b>') +
      attach('station model ' + (river ? 'left' : 'right'), ...target, icon('User', 16) + '<b>人物</b>') +
      '<small class="relativeNote">站位示意</small>';
    return;
  }
  let out = '';
  const [mx, my] = screenPos(origin),
    [sx, sy] = screenPos(active.pos);
  if (mock && active.id === 'river') {
    const d =
      'M' +
      mx +
      ' ' +
      my +
      ' Q' +
      (mx + 10) +
      ' ' +
      (my - 14) +
      ' ' +
      (mx + (sx - mx) * 0.56) +
      ' ' +
      (my - 14) +
      ' T' +
      sx +
      ' ' +
      sy;
    out +=
      '<svg class="path" width="100%" height="100%"><path d="' +
      d +
      '" stroke="#fff" fill="none" stroke-width="7"/><path d="' +
      d +
      '" stroke="#1268ff" fill="none" stroke-dasharray="6 5" stroke-width="4"/></svg>';
  } else if (walkPath?.length) {
    out +=
      '<svg class="path" width="100%" height="100%"><polyline points="' +
      walkPath.map((p) => screenPos(p).join(',')).join(' ') +
      '" fill="none" stroke="#1672ff" stroke-width="4" stroke-linejoin="round"/></svg>';
  }
  out += attach('me', mx, my, '<span></span>');
  const used = [];
  for (const s of [...list].sort((a, b) => Number(b === active) - Number(a === active))) {
    const [x, y] = screenPos(s.pos);
    if (x < -12 || x > w + 12 || y < 0 || y > h + 40) continue;
    const selected = active === s;
    if (!selected && used.some(([ax, ay]) => Math.abs(ax - x) < 65 && Math.abs(ay - y) < 75)) continue;
    used.push([x, y]);
    out += attach(
      'pin ' + (selected ? 'selected' : ''),
      x,
      y,
      button(
        'pin:' + s.id,
        image(s.photo) + (selected ? '<b>' + s.title + '</b>' : ''),
        '',
        '查看' + s.title,
      ),
    );
  }
  pane.innerHTML = out;
}
function frame() {
  const layer = $('#embed');
  if (mode !== 'embed' || awaitingSDK) {
    layer.replaceChildren();
    return;
  }
  const w = layer.clientWidth,
    h = layer.clientHeight;
  if (w < 2 || h < 2) return;
  const tag = viewURL(center, zoom);
  const current = layer.lastElementChild;
  if (current?.src === tag && current.width === String(w) && current.height === String(h)) return;
  const f = document.createElement('iframe');
  f.width = String(w);
  f.height = String(h);
  f.title = '高德地图';
  f.referrerPolicy = 'strict-origin-when-cross-origin';
  f.src = tag;
  f.setAttribute('allow', "geolocation 'none'; camera 'none'; microphone 'none'");
  const epoch = ++loadEpoch;
  const old = [...layer.children].find((el) => el.style.opacity !== '0');
  for (const el of [...layer.children]) if (el !== old) el.remove();
  if (old) f.style.opacity = 0;
  f.onload = () => {
    if (epoch !== loadEpoch) return;
    f.style.opacity = 1;
    for (const el of [...layer.children]) if (el !== f) el.remove();
    layer.style.transform = '';
  };
  layer.append(f);
}
function updateView(animate = false) {
  if (mode === 'sdk' && map) {
    const targetCenter = center.slice(),
      level = zoom;
    applying = true;
    try {
      const rotation = tilt && analysis && !analysis.street ? wrap(-analysis.point.yaw) : 0;
      const pitch = tilt ? 52 : 0;
      if (tilt && map.getRotation() !== rotation) map.setRotation(rotation, true);
      if (tilt && map.getPitch() !== pitch) map.setPitch(pitch, true);
      const old = map.getCenter();
      const near = Number.isFinite(old?.lng) && meters([old.lng, old.lat], targetCenter) < 12000;
      const instant =
        !animate || !near || tilt || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      // A zero duration is not equivalent to omitting duration in the WebGL renderer.
      if (instant) map.setZoomAndCenter(level, targetCenter, true);
      else map.setZoomAndCenter(level, targetCenter, false, detail ? 255 : 360);
    } finally {
      applying = false;
    }
  }
  frame();
  placePins();
}
function syncSDK() {
  if (!map || mode !== 'sdk' || applying) return;
  const c = map.getCenter();
  const level = map.getZoom();
  if (!Number.isFinite(c?.lng) || !Number.isFinite(c?.lat) || !Number.isFinite(level)) return;
  center = [c.lng, c.lat];
  zoom = level;
  placePins();
}
function applyMode(animate = false) {
  map = (tilt && tiltedMap) || flatMap;
  stage().dataset.mode = mode;
  stage().classList.toggle('raw', raw);
  stage().classList.toggle('inclined', tilt);
  $('#attribution').textContent = awaitingSDK
    ? '地图载入中'
    : analysis
      ? analysis.walk
        ? '步行路线'
        : analysis.street
          ? '地点分布'
          : '推测方向'
      : '机位示意';
  // Keep programmatic zoom enabled when the diagram locks map gestures.
  if (mode === 'sdk' && map)
    map.setStatus({
      dragEnable: !detail,
      scrollWheel: !detail,
      doubleClickZoom: !detail,
      keyboardEnable: !detail,
      touchZoom: !detail,
      rotateEnable: tilt,
      pitchEnable: tilt,
    });
  document.querySelectorAll('[data-map-tilt]').forEach((el) => {
    el.hidden = !(mode === 'sdk' && capable);
    el.textContent = tilt ? '2D' : '3D';
    el.setAttribute('aria-pressed', String(tilt));
  });
  updateView(animate);
}
function syncEvents(instance) {
  for (const evt of ['mapmove', 'zoomchange', 'moveend', 'zoomend', 'rotatechange', 'pitchchange']) {
    instance.on(evt, () => {
      if (instance === map) syncSDK();
    });
  }
}
function matchCanvas(instance) {
  if (!instance || stage().clientHeight < 84 || stage().clientWidth < 128) return;
  const size = instance.getSize();
  const w = stage().clientWidth,
    h = stage().clientHeight;
  const canvas = $(instance === flatMap ? '#gaode canvas' : '#perspective canvas');
  if (
    !canvas ||
    Math.abs(canvas.offsetHeight - h) > 2 ||
    Math.abs(canvas.offsetWidth - w) > 2 ||
    Math.abs(size.width - w) > 2 ||
    Math.abs(size.height - h) > 2
  )
    instance.resize();
}
function verifyTilt() {
  if (!tilt || !tiltedMap || mode !== 'sdk' || document.hidden) return;
  const canvas = $('#perspective canvas');
  if (stage().clientHeight < 84 || stage().clientWidth < 128 || (canvas?.width > 1 && canvas?.height > 1))
    return;
  matchCanvas(tiltedMap);
  requestAnimationFrame(() => {
    if (!tilt || (canvas?.width > 1 && canvas?.height > 1) || document.hidden) return;
    tilt = false;
    capable = false;
    if (analysis) showPlan(analysis, true);
    else applyMode();
    toast('三维渲染不可用，已保留平面地图和取景方向');
  });
}
function createPerspective() {
  if (loadingTilt) return;
  loadingTilt = true;
  toast('正在加载三维地图…');
  const original = analysis;
  const fail = () => {
    if (!loadingTilt) return;
    loadingTilt = false;
    capable = false;
    tilt = false;
    applyMode();
    toast('当前设备未能加载三维地图，已保留平面视角');
  };
  try {
    const view = new AMap.Map('perspective', {
      center: center.slice(),
      zoom: Math.round(zoom),
      viewMode: '3D',
      pitch: 52,
      rotation: 0,
      resizeEnable: false,
      showBuildingBlock: true,
    });
    syncEvents(view);
    const timeout = setTimeout(fail, 12000);
    view.on('complete', () => {
      if (!loadingTilt) return;
      clearTimeout(timeout);
      if (!(view.getPitch() > 0)) {
        fail();
        return;
      }
      tiltedMap = view;
      loadingTilt = false;
      if (!detail && mode === 'sdk' && analysis === original) toggleTilt();
    });
  } catch {
    fail();
  }
}
function loadSDK() {
  if (!key) return;
  const fallback = () => {
    if (awaitingSDK) {
      awaitingSDK = false;
      applyMode();
      toast('已切换至简洁地图');
    }
  };
  const timeout = setTimeout(fallback, 10000);
  window._AMapSecurityConfig = { serviceHost: location.origin + '/_AMapService' };
  const src = document.createElement('script');
  window.initSpotAmap = () => {
    try {
      capable = !!window.WebGLRenderingContext;
      flatMap = new AMap.Map('gaode', {
        center: center.slice(),
        zoom,
        viewMode: '2D',
        resizeEnable: false,
      });
      syncEvents(flatMap);
      let ready = false;
      flatMap.on('complete', () => {
        if (ready) return;
        ready = true;
        awaitingSDK = false;
        clearTimeout(timeout);
        matchCanvas(flatMap);
        mode = 'sdk';
        applyMode();
      });
    } catch {
      map = flatMap = null;
      fallback();
    }
  };
  src.onerror = fallback;
  src.src = 'https://webapi.amap.com/maps?v=2.0&key=' + encodeURIComponent(key) + '&callback=initSpotAmap';
  document.head.append(src);
}
export function init(settings) {
  key = settings.key;
  awaitingSDK = !!key;
  applyMode();
  loadSDK();
  let resizeTimer;
  const adapt = () => {
    if (stage().clientHeight < 84 || stage().clientWidth < 128) return;
    const screen = $('#screen');
    if (window.innerWidth >= 180 && window.innerHeight > 180) {
      screen.style.setProperty('--stable-width', screen.clientWidth + 'px');
      screen.style.setProperty('--stable-height', screen.clientHeight + 'px');
    }
    if (mode === 'sdk') {
      matchCanvas(flatMap);
      matchCanvas(tiltedMap);
    }
    clearTimeout(resizeTimer);
    if (mode === 'embed') resizeTimer = setTimeout(frame, 180);
    else if (tilt) resizeTimer = setTimeout(verifyTilt, 600);
    placePins();
  };
  new ResizeObserver(adapt).observe(stage());
  window.addEventListener('pageshow', adapt);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) adapt();
  });
  const layer = $('#tapLayer');
  const points = new Map();
  function start() {
    const pts = [...points.values()];
    const d = pts.length > 1 ? Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]) : 0;
    dragState = { pixel: world(center, zoom), origin: pts[0], distance: d, zoom };
  }
  layer.onpointerdown = (e) => {
    if (detail || raw || mode === 'sdk') return;
    layer.setPointerCapture(e.pointerId);
    points.set(e.pointerId, [e.clientX, e.clientY]);
    start();
  };
  layer.onpointermove = (e) => {
    if (!dragState || !points.has(e.pointerId)) return;
    points.set(e.pointerId, [e.clientX, e.clientY]);
    const [a, b] = points.values();
    if (b) {
      const f = Math.hypot(a[0] - b[0], a[1] - b[1]) / (dragState.distance || 1);
      zoom = clamp(dragState.zoom + Math.round(Math.log2(f || 1)), 12, 19);
      $('#embed').style.transform = 'scale(' + 2 ** (zoom - dragState.zoom) + ')';
    } else {
      const dx = a[0] - dragState.origin[0],
        dy = a[1] - dragState.origin[1];
      center = lnglat([dragState.pixel[0] - dx, dragState.pixel[1] - dy], zoom);
      $('#embed').style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    }
    placePins();
  };
  const release = (e) => {
    if (!points.has(e.pointerId)) return;
    points.delete(e.pointerId);
    dragState = null;
    if (points.size) start();
    else {
      $('#embed').style.transform = '';
      updateView();
    }
  };
  layer.onpointerup = release;
  layer.onpointercancel = release;
  layer.ondblclick = () => changeZoom(1);
  layer.addEventListener(
    'wheel',
    (e) => {
      if (detail || !e.deltaY) return;
      e.preventDefault();
      const t = Date.now();
      if (t - last < 330) return;
      last = t;
      changeZoom(e.deltaY < 0 ? 1 : -1);
    },
    { passive: false },
  );
}
export function display(opts) {
  const smooth = !!analysis || opts.detail !== detail || !!opts.recenter;
  if (analysis) {
    analysis = null;
    tilt = false;
    if (beforePlan) {
      ({ center, zoom } = beforePlan);
      beforePlan = null;
    }
  }
  if (opts.item !== active) walkPath = null;
  list = opts.list;
  active = opts.item;
  origin = opts.origin;
  mock = opts.mock;
  if (opts.detail !== detail) {
    if (opts.detail) {
      display.previous = { center, zoom };
      // Frame the promenade above the waterline without changing the route destination.
      center = active.id === 'river' ? project(active.pos, 18, 48) : active.pos;
      zoom = 17;
    } else if (display.previous) {
      ({ center, zoom } = display.previous);
    }
  }
  detail = opts.detail;
  if (detail) tilt = false;
  if (opts.recenter) {
    center = opts.recenter;
    zoom = opts.zoom || 15;
  }
  if (opts.raw !== undefined) raw = opts.raw;
  center ??= sampleCenter();
  applyMode(smooth);
}
export function changeZoom(delta) {
  if (detail) return;
  zoom = clamp(zoom + delta, 12, 19);
  updateView(true);
}
export function setMode(next) {
  mode = next === 'sdk' && !map ? 'embed' : next;
  applyMode();
}
export function status() {
  return { mode, raw, hasSDK: !!map, center, zoom, tilt, capable };
}
export function tiltButton() {
  return '<button type="button" class="circle tilt" data-action="tilt" data-map-tilt aria-label="切换三维视角" hidden>3D</button>';
}
export function toggleTilt() {
  if (mode !== 'sdk' || !capable) {
    toast('当前设备仅支持平面地图');
    return;
  }
  if (!tilt && !tiltedMap) {
    createPerspective();
    return;
  }
  tilt = !tilt;
  if (analysis) showPlan(analysis, true);
  else applyMode();
  if (tilt && map.getPitch && map.getPitch() < 1) {
    capable = false;
    tilt = false;
    applyMode();
    toast('当前浏览器未开启三维渲染，已切回平面地图');
    return;
  }
  if (tilt) {
    toast('双指旋转看朝向，建筑遮挡请现场确认', 2500);
    setTimeout(verifyTilt, 1200);
  }
}
export function showPlan(plan, reset = true) {
  if (!analysis) {
    beforePlan = { center, zoom };
    tilt = false;
  }
  analysis = plan;
  detail = false;
  raw = false;
  const { point, points, street, landmarks, walk } = plan;
  if (walk) tilt = false;
  if (reset) {
    const all = walk
      ? [walk.from, walk.to, ...walk.path, point.pos]
      : street
        ? points.map((p) => p.pos)
        : [point.pos, ...landmarks.map((l) => l.pos)];
    const w = stage().clientWidth,
      h = $('#explore').clientHeight - $('#panel').offsetHeight;
    if (street && points.length === 1) all.push(project(point.pos, 0, 480), project(point.pos, 180, 480));
    ({ center, zoom } = fitPoints(all, w, h, street ? 16 : 18));
    if (tilt && !street) {
      const d = Math.max(50, ...landmarks.map((l) => meters(point.pos, l.pos)));
      center = project(point.pos, point.yaw, d * 0.36);
      zoom = Math.max(
        6,
        Math.min(18, Math.round(Math.log2((133000 * Math.max(155, h * 0.72)) / d) * 4) / 4),
      );
    }
  }
  applyMode(reset);
}
export function reset() {
  // The panel and filters get their final size in the next display() call.
  center = undefined;
  zoom = 15;
  walkPath = null;
}
export function locate() {
  if (!navigator.geolocation) return Promise.reject(Error('手机定位需要 HTTPS 和位置权限'));
  return new Promise((ok, no) =>
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const raw = [p.coords.longitude, p.coords.latitude];
        if (window.AMap?.convertFrom) {
          AMap.convertFrom(raw, 'gps', (status, result) => {
            if (status === 'complete' && result.locations?.length) {
              const loc = result.locations[0];
              ok({ pos: [loc.lng, loc.lat], converted: true, accuracy: p.coords.accuracy });
            } else no(Error('暂时无法定位，请稍后再试'));
          });
        } else ok({ pos: raw, converted: false, accuracy: p.coords.accuracy });
      },
      () => no(Error('未取得定位，已保留当前区域')),
      { enableHighAccuracy: true, timeout: 11000, maximumAge: 30000 },
    ),
  );
}
export function estimate(s, point, isMock) {
  if (isMock) return '步行 ' + s.walk + ' 分钟 · ' + s.meters + ' 米';
  const d = meters(point, s.pos);
  return '直线约 ' + (d > 999 ? (d / 1000).toFixed(1) + ' 公里' : d + ' 米');
}
