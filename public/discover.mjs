import {
  $,
  image as pic,
  icon as i,
  button as b,
  safe,
  sheet,
  toast,
  dismiss,
  json,
  clamp,
} from './ui.mjs';
import { photos, meters, toAmap, sampleOrigin } from './markers.mjs';
import { heading, rankViews, clusters, closedSite, needsChoice, shootingHints } from './geometry.mjs';
import { beforePanel } from './motion.mjs';
import * as map from './map.mjs';
import { showSchedule, timeLink, options } from './timing.mjs';
import { lowSun, chinaDates, dayLabel } from './light.mjs';
import { regions, series, volume, weekend } from './crowds.mjs';

let config,
  hooks,
  plan = null,
  draft,
  operation,
  choices;
const empty = () => ({
  city: '',
  scene: '城市',
  landmarks: [],
  light: '待确认',
  sunInFrame: false,
  tip: '转动镜头，让地标对齐参考图',
  personX: 64,
  personY: 37,
  height: 48,
});
const example = () => ({
  ...empty(),
  city: '上海',
  scene: '滨水',
  landmarks: [
    { name: '东方明珠广播电视塔', x: 25 },
    { name: '上海中心大厦', x: 62 },
  ],
  light: '金色低阳',
  sunInFrame: true,
  lightHint: '江面反光，太阳接近地平线',
  personX: 70,
  personY: 35,
  tip: '人物放在右侧三分线，留出天际线',
  clue: '示例线索 · 近处有江面，两座地标在对岸',
});
const btn = (cmd, label, css = '', aria = '') => b('sp:' + cmd, label, css, aria);
const go = (cmd, txt, icon = '') => btn(cmd, (icon ? i(icon, 19) : '') + txt, 'primary wide');
const note = (s) => '<p class="explain">' + safe(s) + '</p>';
const fmt = (m) => (m >= 1000 ? (m / 1000).toFixed(1) + ' 公里' : m + ' 米');
const selected = () => plan.points[plan.index];
const provider = () => ({ deepseek: 'DeepSeek', ollama: '本机千问' })[config.provider];
const pos = (p) => p.map((n) => Number(n.toFixed(6))).join(',');
const geo = (args, signal) => json('/api/geo', args, signal);
const sceneNames = ['滨水', '城市', '街景', '公园', '山景'];
const query = (word, city, signal) =>
  geo({ action: 'place', keyword: word, city }, signal).then((x) => x.pois);
const frame = (title, contents) => sheet(title, contents, 'discover');
const failed = (message, cmd, label = '修改后再试') =>
  frame('暂时没有结果', note(message) + go(cmd, label));
const field = (id, caption, value, placeholder = '', max = 36) =>
  '<label class="dField"><span>' +
  caption +
  '</span><input autocomplete="off" maxlength="' +
  max +
  '" id="' +
  id +
  '" value="' +
  safe(value) +
  '" placeholder="' +
  safe(placeholder) +
  '"></label>';
const pinPhoto = (d) => (d?.src ? '<img alt="参考照片" src="' + safe(d.src) + '">' : '');
const currentImage = () => plan?.ref?.src;
export const active = () => !!plan;
function discard() {
  if (draft?.src?.startsWith('blob:') && draft.src !== currentImage()) URL.revokeObjectURL(draft.src);
  draft = undefined;
  choices = undefined;
}
export function cancel() {
  operation?.abort();
  operation = null;
  discard();
}
async function task(message, run, onFail) {
  operation?.abort();
  const ctrl = new AbortController();
  operation = ctrl;
  const waiting = setTimeout(() => {
    if (!ctrl.signal.aborted)
      frame(
        message,
        '<div class="searching">' + i('LoaderCircle', 32) + '</div>' + btn('stop', '取消', 'soft wide'),
      );
  }, 180);
  try {
    await run(ctrl.signal);
  } catch (error) {
    if (ctrl.signal.aborted) return;
    const reason = { 401: '访问已过期，请刷新页面重新进入', 429: '服务繁忙，请稍后再试' }[error.message];
    onFail(reason);
  } finally {
    clearTimeout(waiting);
    if (operation === ctrl) operation = null;
  }
}
function start() {
  cancel();
  frame(
    '想拍哪里？',
    '<p class="intro">用照片里的地标，找回拍摄地点和角度。</p>' +
      btn(
        'upload',
        i('ImagePlus', 28) + '<strong>从相册选照片</strong><small>确认后再识别</small>',
        'dropPhoto',
      ) +
      btn(
        'sample',
        pic('hero', 'mini') +
          '<span><strong>用江畔样片试试</strong><small>从两座地标反推拍摄方向</small></span>' +
          i('ChevronRight', 19),
        'sampleRow',
      ) +
      btn('manual', i('Pencil', 16) + '我知道地标，直接填写', 'flat wide'),
  );
}
async function prepare(input, sample) {
  const temp = sample ? '/photos/hero.jpg' : URL.createObjectURL(input);
  await task(
    '正在处理参考图',
    async (signal) => {
      const im = new Image();
      im.src = temp;
      await im.decode();
      if (signal.aborted) return;
      const ratio = Math.min(1, 640 / Math.max(im.naturalWidth, im.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(im.naturalWidth * ratio);
      canvas.height = Math.round(im.naturalHeight * ratio);
      if (Math.min(canvas.width, canvas.height) < 40) throw Error('size');
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(im, 0, 0, canvas.width, canvas.height);
      let uri = canvas.toDataURL('image/jpeg', 0.77);
      if (uri.length > 355000) uri = canvas.toDataURL('image/jpeg', 0.55);
      if (uri.length > 355000) throw Error('size');
      const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.9));
      if (signal.aborted) return;
      if (!blob) throw Error('size');
      discard();
      draft = {
        src: sample ? temp : URL.createObjectURL(blob),
        uri,
        sample,
        clues: sample ? example() : empty(),
      };
      preview();
    },
    () => failed('未能读取这张照片，请换一张清晰的 JPG 或 PNG 照片。', 'start', '重新选图'),
  );
  if (!sample) URL.revokeObjectURL(temp);
}
function preview() {
  const ai = provider();
  frame(
    '用这张照片找机位',
    '<div class="dPreview">' +
      pinPhoto(draft) +
      '</div>' +
      note(
        ai
          ? '确认后，去除定位信息的缩略图将发给 ' + ai + '。本站不保存照片。请仅使用有权分享的照片。'
          : '可手动填写照片里的公共地标。',
      ) +
      (ai ? go('recognize', '识别图中地标', 'ScanSearch') : '') +
      btn('edit', draft.sample ? '直接使用样片地标' : '自己标地标，不传图', 'soft wide') +
      btn('start', '换一张', 'flat wide'),
  );
}
function recognize() {
  return task(
    '正在识别画面里的地标',
    async (signal) => {
      const clues = await json(
        '/api/recognize',
        { photo: draft.uri, consent: true, destination: config.provider },
        signal,
      );
      if (signal.aborted) return;
      draft.clues = clues;
      edit(clues.landmarks.length ? '' : '未识别出明确的公共地标，请补充名称。');
    },
    (msg) => {
      draft.clues = empty();
      edit(msg || '识别暂时不可用，可以手动标出地标。');
    },
  );
}
// Horizontal positions represent the center lines of the landmarks, not the photographer.
function edit(message = '') {
  const c = draft.clues;
  const form =
    field('city', '城市', c.city, '可不填', 20) +
    '<label class="dField"><span>环境</span><select id="scene">' +
    sceneNames.map((n) => '<option ' + (c.scene === n ? 'selected' : '') + '>' + n + '</option>').join('') +
    '</select></label>';
  const fieldRow = (k) =>
    field(
      'mark' + k,
      '<b class="digit d' + k + '">' + (k + 1) + '</b>',
      c.landmarks[k]?.name,
      k ? '第二座地标（可选）' : '图中可见的公共地标',
    );
  frame(
    '确认画面里的地标',
    (draft.src
      ? '<div class="markOuter"><div id="markFrame">' +
        pinPhoto(draft) +
        [0, 1].map((k) => '<span class="markLine d' + k + '"><b>' + (k + 1) + '</b></span>').join('') +
        '</div></div>'
      : '') +
      (message || c.clue ? '<p class="shortNote">' + safe(message || c.clue) + '</p>' : '') +
      '<div class="pairFields">' +
      form +
      '</div>' +
      fieldRow(0) +
      fieldRow(1) +
      '<div class="lightOptions"><label>参考光线<select id="markLight">' +
      options(c.light) +
      '</select></label><label id="sunLabel" class="sunChoice"><input id="markSun" type="checkbox" ' +
      (c.sunInFrame ? 'checked' : '') +
      '>太阳入镜</label></div>' +
      (draft.src
        ? '<div class="markHints">左右拖动标线，对准照片中地标的中心</div>'
        : '<div class="markHints">按从左到右填写。单个地标仅能推荐周边取景点。</div>') +
      go('resolve', '在高德地图上找机位', 'MapPinned') +
      '<div class="quiet">AI 读图 · 高德查地标 · 按画面角度推算机位</div>',
  );
  draft.x = [c.landmarks[0]?.x ?? 30, c.landmarks[1]?.x ?? 70];
  const sync = () => {
    $('#sunLabel').hidden = !lowSun($('#markLight').value) && $('#markLight').value !== '日间';
  };
  $('#markLight').onchange = sync;
  sync();
  let focus = 0;
  function update() {
    document.querySelectorAll('.markLine').forEach((el, k) => {
      el.style.left = draft.x[k] + '%';
      el.hidden = !$('#mark' + k).value.trim();
      el.classList.toggle('chosen', focus === k);
    });
  }
  for (let k = 0; k < 2; k++) {
    $('#mark' + k).onfocus = () => {
      focus = k;
      update();
    };
    $('#mark' + k).oninput = update;
  }
  if (draft.src) {
    const box = $('#markFrame');
    const percentage = (e) => {
      const rect = box.getBoundingClientRect();
      return clamp(Math.round((100 * (e.clientX - rect.left)) / rect.width), 1, 99);
    };
    box.onpointerdown = (e) => {
      if (!e.isPrimary) return;
      const x = percentage(e);
      const valid = [0, 1].filter((k) => $('#mark' + k).value.trim());
      if (!valid.length) {
        toast('请先填入地标名');
        return;
      }
      const nearest = valid.sort((j, k) => Math.abs(x - draft.x[j]) - Math.abs(x - draft.x[k]))[0];
      if (Math.abs(x - draft.x[nearest]) < 10 || !valid.includes(focus)) focus = nearest;
      box.setPointerCapture(e.pointerId);
      draft.x[focus] = x;
      document.activeElement?.blur();
      update();
    };
    box.onpointermove = (e) => {
      if (!box.hasPointerCapture(e.pointerId)) return;
      draft.x[focus] = percentage(e);
      update();
    };
    update();
  }
}
function getFields() {
  const marks = [0, 1]
    .map((k) => ({ name: $('#mark' + k).value.trim(), x: draft.x[k] }))
    .filter((x) => x.name);
  if (!marks.length) {
    toast('请填一个画面中可见的公共地标');
    return false;
  }
  if (marks.length === 2 && marks[0].name === marks[1].name) {
    toast('第二个地标需要与第一个不同');
    return false;
  }
  const light = $('#markLight').value;
  draft.clues = {
    ...draft.clues,
    landmarks: marks,
    light,
    sunInFrame: !$('#sunLabel').hidden && $('#markSun').checked,
    city: $('#city').value.trim(),
    scene: $('#scene').value,
  };
  return true;
}
function resolve() {
  if (operation || !getFields()) return;
  const { landmarks, city } = draft.clues;
  task(
    '正在高德匹配地标',
    async (signal) => {
      choices = await Promise.all(landmarks.map((l) => query(l.name, city, signal)));
      if (signal.aborted) return;
      if (!choices[0].length) {
        edit('没有找到「' + landmarks[0].name + '」，试试换成正式名称或修改城市。');
        return;
      }
      if (choices.some((list, j) => needsChoice(landmarks[j].name, city, list))) {
        confirmPOIs();
        return;
      }
      await find(
        choices.map((a) => a[0]),
        signal,
      );
    },
    (reason) => failed(reason || '高德地点查询暂时不可用，请检查网络或更换地标。', 'edit'),
  );
}
function confirmPOIs() {
  const uncertain = choices.map(
    (list, j) => list.length && needsChoice(draft.clues.landmarks[j].name, draft.clues.city, list),
  );
  frame(
    '核对高德地点',
    choices
      .map(
        (list, k) =>
          '<label class="poiField">' +
          safe(draft.clues.landmarks[k].name) +
          '<select id="poi' +
          k +
          '">' +
          (uncertain[k] ? '<option value="check">请选择具体地点</option>' : '') +
          list
            .map(
              (p, j) =>
                '<option value="' +
                j +
                '">' +
                safe(p.name + ' · ' + (p.city || '') + p.district + ' ' + p.addr) +
                '</option>',
            )
            .join('') +
          (k ? '<option value="">只用第一个地标</option>' : '') +
          '</select></label>',
      )
      .join('') +
      note(
        choices.some((a) => !a.length)
          ? '第二座地标未匹配。可以修改名称，或只用一座地标。'
          : '地标名或城市可能有歧义，先确认照片里是哪一处。',
      ) +
      go('chosen', '推算候选机位') +
      btn('edit', '修改地标', 'flat wide'),
  );
}
function chosen() {
  if (choices.some((_, k) => $('#poi' + k).value === 'check')) {
    toast('请先核对具体地点，或修改地标名称');
    return;
  }
  const match = choices.map((list, k) => list[$('#poi' + k).value]).filter(Boolean);
  if (!match.length || (match.length === 2 && meters(match[0].pos, match[1].pos) < 55)) {
    toast('请选择两个不同的地标，或只用第一个');
    return;
  }
  task(
    '正在比较观景方向',
    (signal) => find(match, signal),
    (msg) => failed(msg || '请稍后再试。', 'edit'),
  );
}
async function find(places, signal, streetParent = null) {
  const c = draft.clues;
  const anchors = places.map((p, k) => ({ ...p, x: c.landmarks[k].x }));
  if (anchors.length === 2 && meters(anchors[0].pos, anchors[1].pos) < 55) {
    edit('两个名称指向同一处或相距太近。请换一处地标，或只保留一个。');
    return;
  }
  if (anchors.length === 2 && meters(anchors[0].pos, anchors[1].pos) > 15000) {
    edit('两处地标相距超过 15 公里，请核对所在城市和名称。');
    return;
  }
  const result = await geo(
    { action: 'nearby', pos: pos(anchors[0].pos), scene: c.scene, single: anchors.length === 1 },
    signal,
  );
  if (signal.aborted) return;
  const extra = anchors.length === 1 ? shootingHints(anchors[0], choices?.[0]) : [];
  const points = rankViews(anchors, [...extra, ...result.pois], c.scene).slice(0, 3);
  if (!points.length) {
    edit('附近暂时没有方向相符的候选点。可检查照片是否镜像，或只保留一个地标。');
    return;
  }
  if (currentImage()?.startsWith('blob:') && currentImage() !== draft.src)
    URL.revokeObjectURL(currentImage());
  plan = {
    points,
    index: 0,
    landmarks: anchors,
    ref: draft,
    partial: result.partial,
    original: choices,
    parent: streetParent,
  };
  draft = null;
  choices = null;
  draw();
}

const fitLabel = (p) =>
  p.fit === 'pair' ? '双地标方向吻合' : p.fit === 'single' ? '单地标 · 站位仅供参考' : '夹角偏差大';
const direction = (p) => '朝' + heading(p.yaw) + ' ' + (Math.round(p.yaw) % 360) + '°';
const endpoint = () => selected().entry || selected().pos;
const destination = () => selected().name + (selected().entry ? ' · 入口' : ' · 中心点');
function launch() {
  const href = toAmap({ pos: endpoint(), area: destination() }, true);
  return (
    '<a class="primary" href="' +
    safe(href) +
    '" target="_blank" rel="noopener noreferrer">' +
    i('Navigation', 18) +
    '打开高德导航</a>'
  );
}
function tabs() {
  if (plan.featured)
    return (
      '<div class="resultTabs hotTabs">' +
      plan.points
        .map((p, j) => btn('pick:' + j, j + 1 + ' ' + p.short, j === plan.index ? 'chosen' : ''))
        .join('') +
      '</div>'
    );
  return (
    '<div class="resultTabs">' +
    plan.points
      .map((p, j) =>
        btn(
          'pick:' + j,
          p.focused
            ? '所选地点'
            : (plan.street ? '街区 ' : p.fit === 'single' ? '取景点 ' : '机位 ') +
                (j + 1 - Number(!!plan.points[0].focused)),
          j === plan.index ? 'chosen' : '',
        ),
      )
      .join('') +
    '</div>'
  );
}
function panel() {
  const p = selected(),
    walk = plan.walk;
  const light = plan.time?.kind || plan.ref?.clues?.light || '日间';
  const title = '<h2>' + safe(p.name) + '</h2>';
  if (walk)
    return (
      '<div class="resultRow"><strong>' +
      i('Footprints', 20) +
      ' ' +
      walk.minutes +
      ' 分钟 · ' +
      fmt(walk.meters) +
      '</strong>' +
      btn('route', '换起点', 'inlineBtn') +
      '</div>' +
      '<p class="lineText">' +
      safe(walk.label) +
      ' → ' +
      safe(destination()) +
      '</p>' +
      '<small>高德步行规划 · 到达后请在开放区域内核对视线</small>' +
      timeLink('sp:when', light, true) +
      '<div class="planButtons">' +
      launch() +
      (currentImage()
        ? btn('shoot', '跟拍', 'soft')
        : btn('back', plan.street ? '看街区' : '看机位', 'soft')) +
      '</div>'
    );
  if (plan.featured)
    return (
      tabs() +
      '<div class="resultRow"><h2>' +
      safe(p.name) +
      '</h2>' +
      btn('compare', '四区对比' + i('ChevronRight', 14), 'inlineBtn') +
      '</div>' +
      '<p class="lineText">' +
      i('Camera', 16) +
      ' ' +
      p.subject +
      '</p>' +
      '<small>示例街区 · ' +
      p.spots +
      ' 条观景点记录 · 距' +
      p.station +
      '站步行约 ' +
      p.minutes +
      ' 分钟</small>' +
      timeLink('sp:when', light) +
      '<div class="planButtons">' +
      btn('sites', i('MapPin', 18) + '附近能拍什么', 'primary') +
      btn('route', '步行去', 'soft') +
      '</div>'
    );
  const header =
    '<div class="resultRow">' +
    tabs() +
    btn(
      plan.street ? 'list' : 'why',
      (plan.street ? '地点清单' : '推算依据') + i('ChevronRight', 14),
      'inlineBtn',
    ) +
    '</div>';
  if (plan.street)
    return (
      header +
      title +
      '<p class="lineText">' +
      i('MapPin', 15) +
      ' 周边 400 米 · ' +
      p.sites.length +
      ' 处可看地点</p>' +
      (p.focused
        ? '<small>按所选地点查看光线和客流，切换街区可看周边</small>'
        : '<small>按附近取景题材数量排序，与人流量无关</small>') +
      timeLink('sp:when', light) +
      '<div class="planButtons">' +
      btn('around', i('ScanSearch', 18) + '在这附近找机位', 'primary') +
      btn('route', '步行去', 'soft') +
      '</div>'
    );
  return (
    header +
    title +
    '<p class="lineText">' +
    i('Compass', 17) +
    ' ' +
    (p.fit === 'single' ? '约向' + heading(p.yaw) : direction(p)) +
    '<span></span>距' +
    safe(plan.landmarks[0].name.slice(0, 8)) +
    '约 ' +
    fmt(p.distance) +
    '</p>' +
    '<div class="resultRow planHint"><small class="' +
    (p.fit === 'pair' ? '' : 'caution') +
    '">' +
    fitLabel(p) +
    (p.fit === 'single' ? '' : ' · 需现场核对') +
    '</small>' +
    btn('tips', '怎么拍' + i('ChevronRight', 13), 'inlineBtn') +
    '</div>' +
    timeLink('sp:when', light) +
    '<div class="planButtons">' +
    btn('route', i('Navigation', 19) + '步行去这里', 'primary') +
    (currentImage()
      ? btn('shoot', i('Camera', 18) + '用图跟拍', 'soft')
      : btn('start', '添加参考图', 'soft')) +
    '</div>'
  );
}
export function draw(reset = true, side = 0) {
  const finish = beforePanel();
  dismiss();
  const { street, walk, ref } = plan;
  const name = walk
    ? '步行路线'
    : plan.featured
      ? '热门摄影街区'
      : street
        ? '附近可拍'
        : 'single' === selected().fit
          ? '周边取景点'
          : '候选机位';
  const actionBtn = walk
    ? ''
    : street
      ? btn('district:local', i('RefreshCcw', 15) + '搜这片', 'imageSearch')
      : btn('revise', (ref.src ? pinPhoto(ref) : i('Pencil', 15)) + '修正线索', 'imageSearch');
  $('#explore').className = 'planning';
  $('#top').innerHTML =
    '<div class="bar">' +
    btn('back', i('ChevronLeft', 24), 'plain', '返回') +
    '<strong>' +
    name +
    '</strong>' +
    actionBtn +
    '</div>';
  $('#mapTools').innerHTML =
    (walk ? '' : map.tiltButton()) + btn('fit', i('Focus', 20), 'circle', '显示完整范围');
  $('#panel').innerHTML = '<div class="grip"></div>' + panel();
  $('#panel').scrollTop = 0;
  finish(side);
  map.showPlan({ ...plan, point: selected() }, reset);
}
function why() {
  const p = selected();
  const landmarks = plan.landmarks
    .map(
      (a, k) =>
        '<div class="evidence"><b class="digit d' +
        k +
        '">' +
        (k + 1) +
        '</b><span>' +
        safe(a.name) +
        '<small>' +
        safe(a.city + a.district) +
        ' · 画面横向 ' +
        a.x +
        '%</small></span></div>',
    )
    .join('');
  const subject = plan.landmarks[0];
  const marker =
    'https://uri.amap.com/marker?position=' +
    pos(subject.pos) +
    '&name=' +
    encodeURIComponent(subject.name) +
    '&src=zhanzher';
  frame(
    '为什么选这里？',
    landmarks +
      (plan.landmarks.length === 1
        ? '<a href="' +
          safe(marker) +
          '" class="inlineBtn" rel="noopener noreferrer" target="_blank">在高德看地标位置' +
          i('ArrowUpRight', 15) +
          '</a>'
        : '') +
      note(
        (p.fit === 'single'
          ? '只有一处有效地标，无法锁定拍摄点和焦距。这里只推荐附近地点，方向为示意。'
          : '从候选点看，两座地标的水平夹角约 ' +
            Math.round(p.gap) +
            '°。按 25° 到 85° 的镜头视野逐一比较，估计视野约 ' +
            p.fov +
            '°。' +
            (p.fit === 'wide' ? '夹角和参考图差异较大，建议修改线索。' : '')) +
          (p.matches ? '周边地名也符合「' + plan.ref.clues.scene + '」环境。' : ''),
      ) +
      note(
        '蓝色扇形是预计取景范围，橙线指向地标。建筑遮挡、开放时间和画面裁剪都可能影响复刻。' +
          (plan.partial ? '本次只获得部分周边结果。' : ''),
      ) +
      (plan.original ? btn('match', '更换同名地点', 'soft wide') : '') +
      btn('revise', '修正线索', 'flat wide'),
  );
}
function tips() {
  const p = selected(),
    c = plan.ref.clues;
  const mark = plan.landmarks.map((l) => '让' + l.name + '位于画面左起约 ' + l.x + '% 处').join('，');
  frame('站在这里怎么拍', currentImage() ? '<div class="dPreview">' + pinPhoto(plan.ref) + '</div>' : '');
  $('#sheet').insertAdjacentHTML(
    'beforeend',
    '<div class="inst"><span>' +
      i('Compass', 17) +
      '</span>镜头' +
      direction(p) +
      '，先用 1× 取景</div>' +
      note(mark + '。旋转手机对齐，再调整焦距。') +
      '<div class="inst"><span>' +
      i('Camera', 17) +
      '</span>' +
      safe(c.tip || '先对齐建筑的中轴，再调整人物位置') +
      '</div>' +
      note('请留在人行和观景区域内。现场有遮挡时，可以换一个候选点。') +
      go(currentImage() ? 'shoot' : 'route', currentImage() ? '用这张图跟拍' : '查看步行路线'),
  );
}
function follow() {
  const c = plan.ref.clues,
    p = selected();
  const photo = plan.ref.sample ? 'hero' : 'custom';
  if (photo === 'custom') photos.custom = [plan.ref.src, 0, 0];
  const guide = {
    ...p,
    title: p.name,
    photo,
    sample: plan.ref.sample ? 'camera' : photo,
    landmarks: plan.landmarks,
    align:
      '镜头' +
      direction(p) +
      '，' +
      plan.landmarks.map((l) => l.name + '在画面左起' + l.x + '%').join('，'),
    tip: c.tip || '先对齐地标，再调整人物位置',
    target: [c.personX / 100, c.personY / 100, c.height / 100],
  };
  hooks.shoot(guide, photo);
}
function route(message = '') {
  const near = meters(endpoint(), sampleOrigin) < 5500;
  frame(
    '步行去这里',
    '<h3>' +
      safe(destination()) +
      '</h3>' +
      note(
        message ||
          (selected().entry
            ? '优先到达高德收录的入口，请在开放区域内寻找视角。'
            : '未查到入口，终点采用地点中心。到达后请按现场指引进入。'),
      ) +
      go('gps', '从我的位置出发', 'LocateFixed') +
      '<div class="quiet">仅在点击后读取位置，交由高德规划路线</div>' +
      (near ? btn('demoWalk', '从北外滩参考起点出发', 'soft wide') : '') +
      '<div class="startField">' +
      field('startWord', '起点', '', '车站或公共地点') +
      btn('startQuery', '查找', 'inlineBtn') +
      '</div>' +
      '<div class="dLaunch">' +
      launch() +
      '</div>',
  );
}
let starts = [];
function startQuery() {
  const word = $('#startWord').value.trim();
  if (!word) {
    toast('请填写起点');
    return;
  }
  task(
    '正在寻找起点',
    async (signal) => {
      const list = await query(word, selected().city, signal);
      if (signal.aborted) return;
      if (!list.length) {
        route('没有找到这个起点，请换一个更具体的名称。');
        return;
      }
      starts = list;
      frame(
        '选择起点',
        list
          .map((p, j) =>
            btn(
              'origin:' + j,
              i('MapPin', 18) +
                '<span>' +
                safe(p.name) +
                '<small>' +
                safe(p.district + ' ' + p.addr) +
                '</small></span>',
              'option placeSelect',
            ),
          )
          .join(''),
      );
    },
    (reason) => route(reason || '起点查询失败，请稍后再试。'),
  );
}
function walkFrom(origin) {
  task(
    origin ? '正在规划步行路线' : '正在获取位置',
    async (signal) => {
      if (!origin) {
        const location = await map.locate().catch(() => null);
        if (signal.aborted) return;
        if (!location?.converted) {
          route('无法取得准确的高德坐标，可以手动选择起点。');
          return;
        }
        origin = { pos: location.pos, name: '我的位置' };
      }
      const to = endpoint(),
        from = origin.pos;
      if (meters(from, to) > 50000) {
        route('起点离这里超过 50 公里，请选一个更近的步行起点。');
        return;
      }
      const result = await geo(
        { action: 'walk', origin: pos(from), point: pos(to), geometry: true },
        signal,
      );
      if (signal.aborted) return;
      if (!result.path?.length) {
        route('没有查到可显示的步行路径，可以在高德中核对。');
        return;
      }
      plan.walk = { ...result, from, to, label: origin.name };
      draw();
    },
    (msg) => route(msg || '暂时没有可用步行路线，请更换起点或打开高德。'),
  );
}
let areas = [];
function areaSearch(message = '输入景点或街区名，在地图上看周边能拍什么。') {
  cancel();
  frame(
    '换个地方看看',
    note(message) +
      '<form id="areaForm" class="startField">' +
      field('areaWord', '地点', '', '例如 广州塔') +
      '<button type="submit" class="inlineBtn">查找</button></form>',
  );
  $('#areaForm').onsubmit = (e) => {
    e.preventDefault();
    const word = $('#areaWord').value.trim();
    if (!word) {
      toast('请输入地点');
      return;
    }
    task(
      '正在查找地点',
      async (signal) => {
        const rows = await query(word, '', signal);
        if (signal.aborted) return;
        if (!rows.length) {
          areaSearch('没有找到，试试加上城市名称。');
          return;
        }
        areas = rows;
        frame(
          '选一个地点看周边',
          areas
            .map((p, j) =>
              btn(
                'near:' + j,
                i('MapPin', 17) +
                  '<span>' +
                  safe(p.name) +
                  '<small>' +
                  safe(p.city + p.district) +
                  ' · ' +
                  safe(p.addr) +
                  '</small></span>' +
                  i('ChevronRight', 16),
                'option placeSelect',
              ),
            )
            .join('') + btn('area', '换个地点', 'flat wide'),
        );
      },
      (reason) => areaSearch(reason || '地点查询失败，稍后再试。'),
    );
  };
}
function featured() {
  const points = [...regions].sort((a, b) => b.spots - a.spots).map((r) => ({ ...r, sites: [] }));
  const center = map.status().center;
  const index = points.map((r, j) => ({ j, d: meters(r.pos, center) })).sort((a, b) => a.d - b.d)[0].j;
  plan = { street: true, featured: true, points, index, landmarks: [], center };
  draw();
}
function comparison(date = chinaDates()[0], slot) {
  const hours = slot === undefined ? Math.floor((Date.now() / 3600000 + 8) % 24) : Number(slot);
  const rows = plan.points.map((p, j) => ({ p, j, n: series(p, date)[hours] }));
  frame(
    '四区对比',
    '<p class="districtInfo">按模拟观景点数量排序，仅供体验。</p>' +
      '<div class="compareAt"><select id="compareDay" aria-label="对比日期">' +
      chinaDates()
        .map(
          (d) =>
            '<option value="' + d + '" ' + (date === d ? 'selected' : '') + '>' + dayLabel(d) + '</option>',
        )
        .join('') +
      '</select>' +
      '<select id="compareHour" aria-label="对比小时">' +
      Array.from(
        { length: 24 },
        (_, j) =>
          '<option value="' +
          j +
          '" ' +
          (j === hours ? 'selected' : '') +
          '>' +
          String(j).padStart(2, '0') +
          ' 时</option>',
      ).join('') +
      '</select></div>' +
      '<div class="compareLegend">街区 / 观景点记录<span>模拟客流指数</span></div>' +
      rows
        .map(({ p, j, n }) =>
          btn(
            'pick:' + j,
            '<span><strong>' +
              (j + 1) +
              ' ' +
              p.short +
              '</strong><small>' +
              p.spots +
              ' 条 · ' +
              p.station +
              '站 ' +
              p.minutes +
              ' 分</small></span>' +
              '<span class="cMeter"><i style="width:' +
              n +
              '%"></i></span><b>' +
              n +
              '<small>' +
              volume(n) +
              '</small></b>' +
              i('ChevronRight', 14),
            'compareRow ' + (j === plan.index ? 'current' : ''),
          ),
        )
        .join('') +
      '<p class="districtInfo">模拟数据 · ' +
      (weekend(date) ? '周末样例' : '工作日样本') +
      '。仅供演示。</p>' +
      btn('when', '看当前街区的拍摄时间', 'soft wide'),
  );
  const refresh = () => comparison($('#compareDay').value, $('#compareHour').value);
  $('#compareDay').onchange = refresh;
  $('#compareHour').onchange = refresh;
}
function sites() {
  const p = selected();
  if (p.sites.length) {
    siteList();
    return;
  }
  task(
    '正在寻找街区里的取景题材',
    async (signal) => {
      const { pois } = await geo({ action: 'district', pos: pos(p.pos) }, signal);
      if (signal.aborted) return;
      const nearby = pois.filter(
        (s) => !closedSite(s) && meters(s.pos, p.pos) <= 400 && !/停车|卫生间|售票|入口|出口/.test(s.name),
      );
      p.sites = nearby.filter((s, j) => nearby.findIndex((t) => t.name === s.name) === j);
      if (!p.sites.length) p.sites = [{ ...p, sites: [], name: p.keyword }];
      draw(false);
      siteList();
    },
    (msg) => failed(msg || '附近地点暂时不可用。', 'sites', '重新查询'),
  );
}
export function district(scope, requested, focus = null) {
  const center = (requested || map.status().center).map((n) => Math.round(n * 1000) / 1000);
  if (scope !== 'local' && regions.some((r) => meters(r.pos, center) < 3500)) {
    featured();
    return;
  }
  if (plan?.street && !plan.featured && !requested && meters(center, plan.center) < 150) {
    toast('已显示这片区域，移动地图可搜其他地方');
    return;
  }
  task(
    '正在查找附近的景点',
    async (signal) => {
      const data = await geo({ action: 'district', pos: pos(center) }, signal);
      if (signal.aborted) return;
      const points = clusters(data.pois, 3, focus);
      if (!points.length) {
        frame(
          '附近暂未找到景点',
          note('拖动地图，换一片区域再试。也可以用照片里的地标来找。') +
            go('start', '以图找机位', 'ScanSearch'),
        );
        return;
      }
      plan = { street: true, points, index: 0, landmarks: [], center };
      draw();
    },
    (msg) =>
      failed(
        msg || '高德周边查询暂时不可用。',
        requested ? 'area' : 'district',
        requested ? '换个地点' : '重试',
      ),
  );
}
function siteList() {
  frame(
    '这片街区可以拍什么',
    note(
      plan.featured
        ? '高德本次检索返回的 400 米内部分地点。点选一个地点，试着从周围拍它。'
        : '从地图中心周边 1.4 公里内的高德结果中，按 400 米聚合并去重。点选一个地点，试着从周围拍它。',
    ) +
      selected()
        .sites.map((p, j) =>
          btn(
            'around:' + j,
            i('Landmark', 18) +
              '<span>' +
              safe(p.name) +
              '<small>' +
              safe(p.addr || p.district) +
              '</small></span>' +
              i('ChevronRight', 15),
            'option placeSelect',
          ),
        )
        .join(''),
  );
}
function around(j) {
  const p = selected().sites[Number(j || 0)];
  draft = {
    clues: {
      ...empty(),
      city: p.city,
      light: plan.time?.kind || '日间',
      landmarks: [{ name: p.name, x: 50 }],
      scene: /江|河|湾|水|外滩|湖/.test(p.name) ? '滨水' : '城市',
      tip: '对照地标的轮廓，试试用街景做前景',
    },
  };
  choices = null;
  task(
    '正在寻找周边取景点',
    (signal) => find([p], signal, plan),
    (msg) => failed(msg || '附近没有合适的候选点。', 'edit'),
  );
}
function back() {
  cancel();
  dismiss();
  if (plan.walk) {
    plan.walk = null;
    draw();
    return;
  }
  if (currentImage()?.startsWith('blob:')) {
    URL.revokeObjectURL(currentImage());
    delete photos.custom;
  }
  plan = plan.parent || null;
  if (plan) draw();
  else hooks.leave();
}
function pick(j) {
  if (plan.walk || !plan.points[j]) return;
  const side = Math.sign(j - plan.index);
  if (side && plan.time) delete plan.time.day;
  plan.index = j;
  draw(true, side);
}
function when() {
  const activePlan = plan,
    c = plan.ref?.clues;
  showSchedule({
    point: selected(),
    kind: c?.light || '日间',
    sunInFrame: !!c?.sunInFrame,
    lightHint: c?.lightHint,
    ...plan.time,
    walk: plan.walk?.minutes || 0,
    save: (value) => {
      if (plan !== activePlan) return;
      activePlan.time = value;
      const label = $('#panel .timeLink strong');
      if (label && !plan.walk) label.textContent = value.kind === '待确认' ? '选择光线' : value.kind;
    },
    action: plan.walk ? 'dismiss' : 'sp:route',
    actionLabel: plan.walk ? '返回步行路线' : '规划步行路线',
  });
}
export function swipe(dir) {
  if (dir === 'down') {
    back();
    return;
  }
  if (plan.walk) return;
  const n = plan.points.length;
  if (dir === 'left' || dir === 'right') pick((plan.index + (dir === 'left' ? 1 : -1) + n) % n);
  if (dir === 'up') plan.featured ? comparison() : plan.street ? siteList() : why();
}
export function action(command, arg) {
  switch (command) {
    case 'area':
      areaSearch();
      break;
    case 'near':
      if (areas[arg]) district('local', areas[arg].pos, areas[arg]);
      break;
    case 'start':
      start();
      break;
    case 'stop':
      cancel();
      dismiss();
      break;
    case 'upload':
      $('#findFile').click();
      break;
    case 'sample':
      prepare(null, true);
      break;
    case 'manual':
      draft = { clues: empty() };
      edit();
      break;
    case 'recognize':
      recognize();
      break;
    case 'edit':
      edit();
      break;
    case 'revise':
      draft = { ...plan.ref };
      edit();
      break;
    case 'match':
      draft = { ...plan.ref };
      choices = plan.original;
      confirmPOIs();
      break;
    case 'resolve':
      resolve();
      break;
    case 'chosen':
      chosen();
      break;
    case 'back':
      back();
      break;
    case 'fit':
      draw();
      break;
    case 'pick':
      pick(Number(arg));
      break;
    case 'why':
      why();
      break;
    case 'tips':
      tips();
      break;
    case 'shoot':
      follow();
      break;
    case 'route':
      route();
      break;
    case 'when':
      when();
      break;
    case 'startQuery':
      startQuery();
      break;
    case 'origin':
      walkFrom(starts[Number(arg)]);
      break;
    case 'demoWalk':
      walkFrom({ pos: sampleOrigin, name: '北外滩参考起点' });
      break;
    case 'gps':
      walkFrom();
      break;
    case 'district':
      district(arg);
      break;
    case 'hot':
      featured();
      break;
    case 'compare':
      comparison();
      break;
    case 'sites':
      sites();
      break;
    case 'list':
      siteList();
      break;
    case 'around':
      around(arg);
      break;
  }
}
export function init(settings, callbacks) {
  config = settings;
  hooks = callbacks;
  $('#findFile').onchange = (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > 24 * 1024 * 1024 || !/^image\/(jpeg|png|webp|avif|heic|heif|gif)$/i.test(f.type)) {
      toast('请选择 24 MB 以内的普通照片');
      return;
    }
    prepare(f, false);
  };
}
