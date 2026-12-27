import { $, safe, button as b, icon as i, json, sheet } from './ui.mjs';
import {
  dayLabel,
  lights,
  lowSun,
  planDays,
  timeString as clock,
  sunAt,
  chinaDates,
  minFlowDrop,
} from './light.mjs';
import {
  crowdAt,
  crowdIn,
  crowdNote,
  pickProfile,
  flowMessage,
  series,
  regions,
  volume,
} from './crowds.mjs';
import { reveal, changeSwitch } from './motion.mjs';
import { signed } from './geometry.mjs';

export const photoLight = (ref) =>
  ({
    trees: '日间',
    tower: '日间',
    hero: '金色低阳',
    look: '日间',
    smile: '金色低阳',
    bridge: '日落',
    night: '夜景',
  })[ref] || '待确认';
export const options = (kind) =>
  (lights.includes(kind) ? lights : ['待确认', ...lights])
    .map((n) => '<option' + (kind === n ? ' selected' : '') + '>' + n + '</option>')
    .join('');
export const timeLink = (action, kind, travel = false) =>
  b(
    action,
    i('Sun', 18) +
      '<strong>' +
      (travel ? '几点出发' : kind === '待确认' ? '选择光线' : safe(kind)) +
      '</strong><span>' +
      (travel ? '按拍摄时间倒推步行' : '最佳时间与错峰') +
      '</span>' +
      i('ChevronRight', 16),
    'timeLink',
  );
const localBtn = (key, value, body, cls = '', attrs = '') =>
  '<button type="button" class="' +
  cls +
  '" data-' +
  key +
  '="' +
  value +
  '" ' +
  attrs +
  '>' +
  body +
  '</button>';
const span = (s) => clock(s.start) + '–' + clock(s.end);
const hour = (minutes) => (minutes == null ? '—' : clock(minutes));
function directionText(s, state) {
  const { point: p, kind } = state;
  if (!s || kind === '夜景' || kind === '傍晚蓝调') return '';
  const a = Math.round(s.mid.azimuth);
  const diff = Number.isFinite(p.yaw) ? Math.abs(signed(s.mid.azimuth - p.yaw)) : null;
  const text = diff === null ? '' : diff < 45 ? '逆光' : diff > 135 ? '顺光' : '侧光';
  return '太阳 ' + a + '°' + (text ? ' · 镜头 ' + (Math.round(p.yaw) % 360) + '° · ' + text : '');
}
function chart(row, p) {
  const { times, best } = row;
  const start = Math.min(300, (times.rise ?? 330) - 30, best?.start ?? 300),
    end = Math.max(1290, (times.set ?? 1260) + 45, best?.end ?? 1290);
  const x = (t) => Math.round(((t - start) * 300) / (end - start)) + 10;
  const y = (t) => Math.round(45 - Math.max(-8, Math.min(80, sunAt(p.pos, row.date, t).altitude)) * 0.46);
  const stops = [
    ['0%', '#798bd3'],
    [(100 * ((times.rise ?? 400) - start)) / (end - start) + '%', '#ffb659'],
    ['48%', '#ffc34b'],
    [(100 * ((times.set ?? 1100) - start)) / (end - start) + '%', '#ff9c3f'],
    ['100%', '#798bd3'],
  ];
  const curve = Array.from({ length: 65 }, (_, k) => {
    const t = start + ((end - start) * k) / 64;
    return x(t) + ',' + y(t);
  }).join(' ');
  const t = best ? (best.start + best.end) / 2 : 0;
  const mark = best
    ? '<rect x="' +
      (x(t) - 7) +
      '" y="2" width="14" height="54" rx="7" fill="#176afa" opacity=".12"/><circle cx="' +
      x(t) +
      '" cy="' +
      y(t) +
      '" r="5.6" stroke="#fff" stroke-width="2" fill="#176afa"/>'
    : '';
  return (
    '<svg class="sunCurve" aria-label="太阳高度变化，蓝点标出推荐时间" viewBox="0 0 320 58"><defs><linearGradient id="sunArc">' +
    stops.map(([x, color]) => '<stop offset="' + x + '" stop-color="' + color + '"/>').join('') +
    '</linearGradient></defs><path d="M10 45H310" stroke="#c3cbd7" stroke-dasharray="3 3"/><polyline points="' +
    curve +
    '" fill="none" stroke="url(#sunArc)" stroke-width="3" stroke-linecap="round"/>' +
    mark +
    '</svg>'
  );
}
function timeText(s, st) {
  const { walk } = st;
  if (!s) return '';
  return (
    '<div class="clockSteps">' +
    (walk
      ? '<span><b>' + clock(s.leave) + '</b>出发 · 步行 ' + walk + ' 分钟</span>' + i('ChevronRight', 14)
      : '') +
    '<span><b>' +
    clock(s.arrive) +
    '</b>提前到场</span>' +
    i('ChevronRight', 14) +
    '<span><b>' +
    clock(s.start) +
    '</b>开始拍摄</span></div>'
  );
}
function crowdInfo(row, st) {
  const { best, standard } = row;
  const region = st.area;
  if (st.flowPending) return '正在查询机位所在区域的分时客流…';
  if (!region)
    return safe(
      (st.areaName ? st.areaName + ' · ' : '') + flowMessage(st.flowStatus) + '，仅按光线与可用天气推荐。',
    );
  if (!best) return '先满足光线和可达条件，再比较客流。';
  if (!best.crowd) return safe(crowdNote(region, row.date));
  const index = best.crowd.index,
    old = standard?.crowd?.index;
  const changed = st.avoid && old - index >= minFlowDrop;
  const summary = changed
    ? '比 ' + clock(standard.start) + ' 低 ' + (old - index) + ' 点 · 客流指数 ' + old + ' → ' + index
    : '客流指数 ' + index + ' · ' + volume(index) + (st.avoid ? '，保留原时段' : '，仅按光线排序');
  return (
    '<strong class="flowResult">' +
    safe(summary) +
    '</strong><span class="flowSource">' +
    safe(crowdNote(region, row.date)) +
    '</span>'
  );
}
function compare(row, area) {
  if (!area || !row.best) return '';
  const s = row.best,
    seriesData = series(area, row.date);
  const bars = seriesData
    .map(
      (v, j) =>
        '<span class="' +
        (j * 60 < s.end && (j + 1) * 60 > s.start ? 'atTime' : '') +
        '" style="height:' +
        Math.max(4, v) +
        '%"></span>',
    )
    .join('');
  const figures = area.monthly
    ? []
    : regions
        .map((r) => ({ r, n: crowdAt(r.pos, row.date, s.start, s.end).index }))
        .sort((a, b) => a.n - b.n);
  return (
    '<div role="img" aria-label="全天客流，蓝色为拍摄时段。' +
    safe(span(s)) +
    ' 指数 ' +
    s.crowd.index +
    '" class="trafficBars">' +
    bars +
    '</div>' +
    '<div class="trafficScale"><span>0时</span><span>6时</span><span>12时</span><span>18时</span><span>24时</span></div>' +
    (area.monthly
      ? ''
      : '<details class="sameTime"><summary>同一时段，比较四个街区</summary>' +
        '<p>在 ' +
        span(s) +
        ' 拍摄，此处使用模拟客流指数。换到对岸会改变背景和光线方向。</p>' +
        figures
          .map(
            ({ r, n }) =>
              '<div class="miniCompare ' +
              (r === area ? 'here' : '') +
              '"><span>' +
              r.short +
              (r === area ? ' · 当前' : '') +
              '</span><div><i style="width:' +
              n +
              '%"></i></div><strong>' +
              n +
              '</strong></div>',
          )
          .join('') +
        '<p>数据周期为 2026.11.26–12.25，跨小时取较忙的一小时。当天活动和现场人数可能不同。</p></details>')
  );
}
function reason(row, st) {
  const { best, times } = row;
  const yaw = Number.isFinite(st.point.yaw) ? Math.round(st.point.yaw) % 360 : null;
  if (!best) {
    if (row.reason.includes('朝向') && yaw !== null)
      return (
        '镜头朝 ' +
        yaw +
        '°，日出约 ' +
        times.riseAz +
        '°，日落约 ' +
        times.setAz +
        '°。可换机位，或主动关闭太阳入镜要求。'
      );
    if (row.reason.includes('天气') || row.weather.grade < 0) return '换一天寻找相同光线，或手动调整目标。';
    return '换一天查看，原图的光线要求会保留。';
  }
  const kind = st.kind;
  const note =
    kind === '夜景'
      ? '城市亮灯时间请现场核对'
      : kind === '傍晚蓝调'
        ? '日落后短暂的蓝调，先架好相机'
        : kind === '日间'
          ? '保留自然日光，避开低照度时段'
          : kind === '阴天柔光'
            ? '选择太阳升高且有云层的时段'
            : best.mid.am
              ? '晨光窗口，太阳在东侧'
              : '傍晚暖光，太阳在西侧';
  const hints = [
    note,
    directionText(best, st),
    row.unchecked ? '缺少镜头朝向，太阳能否入镜需现场确认' : '',
    row.weather.hint,
  ].filter(Boolean);
  return hints.map((s) => '<span>' + safe(s) + '</span>').join('');
}
function detail(row, st) {
  const region = st.area;
  const fc = st.forecast;
  return (
    '<details class="sourceNotes"><summary>依据和限制</summary>' +
    (st.lightHint ? '<p>参考图线索 · ' + safe(st.lightHint) + '</p>' : '') +
    '<p>' +
    safe(
      fc
        ? '高德天气 · ' + fc.area + ' · ' + fc.reported + ' 发布。仅区分白天和夜间，云层和能见度会变化。'
        : '未取得有效天气预报。时间只按太阳位置估计。',
    ) +
    '</p>' +
    '<p>按机位和北京时间计算太阳高度与方位，未模拟楼宇和地形遮挡。预留 10 分钟找位置，可按步行路线倒推出发时间。</p>' +
    '<p>' +
    safe(
      row.checked
        ? '按高德今日开放时间过滤 · ' + st.point.hours
        : '缺少当日开放时间，请自行核对开放和亮灯安排。',
    ) +
    '</p>' +
    (region?.provider !== 'yunrui' && !st.flowPending
      ? '<p>' + safe(flowMessage(st.flowStatus) + (region ? '，本次使用街区模拟数据。' : '。')) + '</p>'
      : '') +
    (region
      ? '<p>客流指数为 0–100，100 代表样本峰值。跨小时取较高值。在光线和天气同档时，至少低 ' +
        minFlowDrop +
        ' 点才改选。切换错峰只对比所选日期。</p>'
      : '') +
    '<p>' +
    safe(region ? region.source : '仅在机位有对应的分时样本时使用历史客流，附近景点数量不参与错峰计算。') +
    '</p></details>'
  );
}
function build(st) {
  const { point, kind, loading } = st;
  const { first, days } = planDays({ ...st, crowdAt: (_pos, ...args) => crowdIn(st.area, ...args) });
  const row = days.find((d) => d.date === st.day) || first || days[0];
  const { best, times } = row;
  const chip = days
    .map((d, j) =>
      localBtn(
        'day',
        j,
        '<strong>' +
          dayLabel(d.date, st.now) +
          '</strong><small>' +
          safe(loading ? '查天气…' : d.sky || '天气未知') +
          '</small>',
        (d === row ? 'selected ' : '') + (d === first ? 'prefer' : ''),
        'aria-pressed="' + (d === row) + '"',
      ),
    )
    .join('');
  const allowSun = lowSun(kind) || kind === '日间';
  const top =
    '<div class="planPlace">' +
    i('MapPin', 15) +
    '<strong>' +
    safe(point.name || point.title) +
    '</strong><span>北京时间</span></div>' +
    '<div class="lightOptions"><label>想拍<select aria-label="目标光线" id="timeLight">' +
    options(kind) +
    '</select></label>' +
    (allowSun
      ? '<label class="sunChoice"><input type="checkbox" id="sunInFrame" ' +
        (st.sunInFrame ? 'checked' : '') +
        '>太阳入镜</label>'
      : '') +
    '</div>';
  if (!lights.includes(kind))
    return top + '<p class="explain">未确定照片的明暗条件。先选择一种光线，再推荐相符的拍摄时段。</p>';
  const alt =
    first && row !== first
      ? localBtn(
          'day',
          days.indexOf(first),
          '查看' + dayLabel(first.date, st.now) + ' · ' + span(first.best) + i('ChevronRight', 14),
          'altTime',
        )
      : '';
  const badge = loading
    ? '正在核对天气'
    : st.flowPending
      ? '正在核对客流'
      : !best
        ? '暂无匹配时段'
        : !row.sky
          ? '仅按光线估算'
          : row === first
            ? '优先推荐'
            : '当日可拍';
  const area = st.area;
  return (
    top +
    '<div class="dayOptions">' +
    chip +
    '</div>' +
    '<div class="sunCard ' +
    (best ? '' : 'noWindow') +
    '">' +
    '<div class="clockLabel"><span>' +
    i('Sun', 17) +
    badge +
    '</span><span>' +
    safe(kind) +
    (row.directed ? ' · 太阳入镜' : '') +
    '</span></div>' +
    (best
      ? '<div class="bestClock">' + span(best) + '</div>'
      : '<strong class="noSlot">' + safe(row.reason) + '</strong>') +
    '<div class="lightReason">' +
    reason(row, st) +
    '</div>' +
    chart(row, point) +
    '<div class="sunTicks"><span>日出 ' +
    hour(times.rise) +
    '</span><span>日落 ' +
    hour(times.set) +
    '</span></div></div>' +
    timeText(best, st) +
    (area
      ? '<div class="avoidLine"><strong>' +
        i('User', 17) +
        '同等光线下错峰</strong>' +
        localBtn(
          'avoid',
          1,
          '<span></span>',
          'switch ' + (st.avoid ? 'on' : ''),
          'role="switch" aria-label="同等光线下错峰" aria-checked="' +
            st.avoid +
            '" ' +
            (!area || !best?.crowd ? 'disabled' : ''),
        ) +
        '</div>'
      : '') +
    '<div aria-live="polite" class="crowdHint' +
    (area ? '' : ' noCoverage') +
    '">' +
    crowdInfo(row, st) +
    '</div>' +
    alt +
    compare(row, area) +
    detail(row, st) +
    (st.action
      ? '<div class="timingFooter">' +
        (best || st.action === 'dismiss'
          ? b(st.action, st.actionLabel || '查看步行路线', 'primary wide')
          : b('dismiss', '返回地图核对机位', 'soft wide')) +
        '</div>'
      : '')
  );
}
export function showSchedule(opts) {
  const now = Date.now();
  const st = {
    ...opts,
    now,
    avoid: opts.avoid ?? true,
    day: opts.day || null,
    loading: true,
    flowPending: true,
    area: null,
  };
  sheet('什么时候拍？', '<div id="scheduleView"></div>', 'timing');
  const view = $('#scheduleView');
  const paint = (kind) => {
    if (!view.isConnected) return;
    const notesOpen = view.querySelector('.sourceNotes')?.open;
    view.innerHTML = build(st);
    if (notesOpen && view.querySelector('.sourceNotes')) view.querySelector('.sourceNotes').open = true;
    if (kind === 'switch') changeSwitch(view.querySelector('.switch:enabled span'), st.avoid);
    if (kind) reveal(view.querySelector(kind === 'switch' ? '.bestClock' : '.sunCard'), 0, 7);
    opts.save?.({ kind: st.kind, sunInFrame: st.sunInFrame, avoid: st.avoid, day: st.day });
  };
  view.onchange = (e) => {
    if (e.target.id === 'timeLight') {
      st.kind = e.target.value;
      st.day = null;
      if (!lowSun(st.kind) && st.kind !== '日间') st.sunInFrame = false;
    } else if (e.target.id === 'sunInFrame') {
      st.sunInFrame = e.target.checked;
      st.day = null;
    } else return;
    paint('light');
  };
  view.onclick = (e) => {
    const hit = e.target.closest('[data-day],[data-avoid]');
    if (!hit) return;
    if (hit.dataset.day !== undefined) st.day = chinaDates(st.now)[Number(hit.dataset.day)];
    if (hit.dataset.avoid) {
      st.avoid = !st.avoid;
      const current = view.querySelector('[data-day].selected');
      if (current) st.day = chinaDates(st.now)[Number(current.dataset.day)];
    }
    paint(hit.dataset.avoid ? 'switch' : 'day');
  };
  paint();
  const controller = new AbortController();
  const observer = new MutationObserver(() => {
    if (!view.isConnected) {
      controller.abort();
      observer.disconnect();
    }
  });
  observer.observe($('#sheet'), { childList: true });
  const request = async (args) => {
    if (!args) return null;
    try {
      return await json('/api/geo', args, controller.signal);
    } catch (err) {
      return { status: err.message === '429' ? 'limited' : 'offline' };
    }
  };
  const update = () => {
    if (!st.loading && !st.flowPending) observer.disconnect();
    if (view.isConnected && !controller.signal.aborted) paint();
  };
  const { adcode, pos } = opts.point;
  request(/^\d{6}$/.test(adcode) ? { action: 'forecast', adcode } : null).then((fc) => {
    st.forecast = fc?.days ? fc : null;
    st.loading = false;
    update();
  });
  request({ action: 'area', pos: pos.map((n) => n.toFixed(6)).join(',') }).then((result) => {
    st.areaName = result?.name;
    st.flowPending = false;
    st.area = pickProfile(result, pos, now);
    st.flowStatus =
      result?.status === 'study'
        ? result.reason
        : result?.status === 'ok' && !st.area?.monthly
          ? 'unverified'
          : result?.status;
    update();
  });
}
