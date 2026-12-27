import {
  $,
  icon as i,
  button as b,
  image as pic,
  toast,
  dismiss,
  sheet,
  safe,
  watchSwipe,
  json,
} from './ui.mjs';
import { places, sampleOrigin, meters, labels, toAmap, galleryGuides } from './markers.mjs';
import { beforePanel, reveal } from './motion.mjs';
import * as map from './map.mjs';
import * as discover from './discover.mjs';
import { showSchedule, photoLight } from './timing.mjs';
import { openCamera, closeCamera, cameraAction } from './shoot.mjs';
const settings = {};
let item = places[0],
  origin = sampleOrigin,
  detail = false,
  raw = false,
  mock = true,
  limit = 15,
  filter = '全部',
  favorites = false,
  locationOkay = false,
  approx = false,
  shooting = false,
  ref = 'hero',
  galleryIndex = 0;
let marks = new Set();
try {
  marks = new Set(JSON.parse(localStorage.getItem('saved') || '[]'));
} catch {}
const pill = (a, t) => b(a, t + i('ChevronDown', 14), 'filter');
const one = (a, t, n, on = false) =>
  b(a, i(n, 20) + t + (on ? i('Check', 18) : ''), 'option ' + (on ? 'active' : ''));
const text = (s) => '<p class="explain">' + safe(s) + '</p>';
const sampleNote =
  '<p class="sampleNote">' + i('Info', 14) + '目前仅收录北外滩示例机位，样片由 AI 生成</p>';
const titleBar = () =>
  '<div class="bar">' +
  b('base', i('ChevronLeft', 26), 'plain', '查看底图') +
  b(
    'where',
    '<strong>附近机位</strong><small>' +
      (mock ? '上海 · 北外滩' : approx ? '大致位置' : '当前位置') +
      i('ChevronDown', 11) +
      '</small>',
    'areaTitle',
    '推荐范围',
  ) +
  b('sp:start', i('ScanSearch', 18) + '以图找机位', 'imageSearch') +
  b('layers', i('Layers', 22), 'plain', '图层和选项') +
  '</div>';
function candidates() {
  return places
    .filter(
      (s) =>
        (!favorites || marks.has(s.id)) &&
        (filter === '全部' || s.type.includes(filter)) &&
        (mock ? s.walk <= limit : meters(s.pos, origin) <= limit * 80),
    )
    .sort((a, b) => meters(origin, a.pos) - meters(origin, b.pos));
}
function show(opts = {}) {
  const finish = beforePanel(),
    list = candidates();
  if (!list.includes(item) && list.length && !detail) {
    item = list[0];
    ref = item.photo;
  }
  const dist = map.estimate(item, origin, mock);
  $('#explore').className = raw ? 'baseview' : detail ? 'detail' : 'browse';
  $('#top').innerHTML = raw
    ? b('base', i('Camera', 19) + ' 显示附近机位', 'filter')
    : detail
      ? '<div class="split">' +
        b('back', i('ChevronLeft', 22), 'circle', '返回地图') +
        b(
          'save',
          i('Heart', 19),
          'circle ' + (marks.has(item.id) ? 'saved' : ''),
          marks.has(item.id) ? '取消收藏' : '收藏',
        ) +
        '</div>'
      : titleBar() +
        '<div class="filters">' +
        pill('range', (mock ? '步行 ' : '约 ') + limit + ' 分钟') +
        pill('genre', filter === '全部' ? '全部类型' : filter) +
        (favorites
          ? b('favorites', '收藏 ×', 'filter')
          : b('sp:district', i('Building2', 15) + '摄影街区', 'filter districtBtn', '摄影街区')) +
        '</div>';
  $('#mapTools').innerHTML =
    raw || detail
      ? ''
      : map.tiltButton() +
        '<div class="zoomTools">' +
        b('plus', i('Plus', 18), 'plain', '放大地图') +
        b('minus', i('Minus', 18), 'plain', '缩小地图') +
        '</div>' +
        b('locate', i('LocateFixed', 23), 'circle', '按我的位置推荐');
  const counts =
    '<span class="people">' +
    i('Images', 15) +
    item.area +
    ' · ' +
    new Set([item.photo, ...item.gallery]).size +
    ' 张参考图</span>';
  const reach = '<span class="distance">' + i(mock ? 'Footprints' : 'MapPin', 15) + dist + '</span>';
  const preview =
    '<div class="grip"></div>' +
    b(
      'detail',
      pic(item.photo, 'cover') +
        '<span class="previewText"><strong>' +
        item.title +
        '</strong>' +
        reach +
        counts +
        '</span>' +
        i('ChevronRight', 21),
      'preview',
      '展开' + item.title,
    );
  const none =
    '<div class="grip"></div><div class="noResults">' +
    (mock || favorites
      ? '<strong>' +
        (favorites ? '这里还没有收藏' : '没有符合条件的机位') +
        '</strong>' +
        b('reset', '重置筛选', 'soft')
      : '<div><strong>附近能拍什么？</strong><small>沿地图找景点和取景方向</small></div>' +
        b('sp:district:local', '搜这片', 'primary')) +
    '</div>';
  const info =
    '<div class="grip"></div><div class="heading"><h1>' +
    item.title +
    '</h1>' +
    b(
      'when',
      i('Sun', 16) + '最佳时间与错峰' + i('ChevronRight', 14),
      'detailTime',
      '最佳时间与错峰，' + photoLight(ref),
    ) +
    '</div>' +
    '<p class="sub">' +
    item.area +
    ' · ' +
    dist +
    '</p>' +
    '<div class="detailPhoto" data-photo="' +
    safe(ref) +
    '">' +
    b('large', pic(ref, 'full'), 'hero', '放大参考照片') +
    b('recent', i('Images', 15) + '参考相册', 'recent', '查看参考相册') +
    '</div>' +
    '<div class="inst"><span>摄影师</span>' +
    item.camera +
    '</div><div class="inst"><span>人物</span>' +
    item.person +
    '</div>' +
    '<div class="bottomActions">' +
    b('route', i('Navigation', 18) + '步行去机位', 'primary') +
    b('shoot', i('Camera', 19) + '跟拍', 'soft') +
    '</div>';
  const panel = $('#panel');
  panel.innerHTML = raw ? '' : detail ? info : (list.length ? preview : none) + sampleNote;
  panel.scrollTop = 0;
  finish(opts.side);
  map.display({ item, list, origin, mock, detail, raw, ...opts });
}
function changeItem(s) {
  item = s;
  ref = item.photo;
  galleryIndex = 0;
}
function detailFor(s) {
  if (!s) return;
  changeItem(s);
  detail = true;
  raw = false;
  show();
}
function save() {
  if (marks.has(item.id)) marks.delete(item.id);
  else marks.add(item.id);
  try {
    localStorage.setItem('saved', JSON.stringify([...marks]));
  } catch {}
  const heart = $('#top [data-action=save]');
  if (heart) {
    heart.classList.toggle('saved', marks.has(item.id));
    heart.setAttribute('aria-label', marks.has(item.id) ? '取消收藏' : '收藏');
    reveal(heart);
  }
  toast(marks.has(item.id) ? '已收藏到本机' : '已取消收藏');
}
function switchSample() {
  mock = true;
  locationOkay = false;
  approx = false;
  origin = sampleOrigin;
  limit = 15;
  filter = '全部';
  favorites = false;
  raw = false;
  detail = false;
  changeItem(places[0]);
  map.reset();
  show();
}
function openLayers() {
  const s = map.status();
  sheet(
    '图层与选项',
    one('favorites', '只看已收藏的机位', 'Heart', favorites) +
      one('base', '浏览高德原图', 'Map') +
      (s.hasSDK
        ? one('layer:sdk', '标准地图', 'MapPin', s.mode === 'sdk') +
          one('layer:embed', '简洁地图', 'Layers', s.mode === 'embed')
        : '') +
      one('reset', '回到北外滩', 'RotateCcw') +
      (settings.local
        ? one('setup', '高德开发者配置', 'Lock') + one('qr', '手机扫码', 'QrCode')
        : settings.hosted
          ? one('devices', '切换设备', 'QrCode')
          : '') +
      text('北外滩为示意机位，样片由 AI 生成。开启定位可探索附近的拍摄地点。'),
  );
}
function gallery(n) {
  galleryIndex = (n + item.gallery.length) % item.gallery.length;
  const p = item.gallery[galleryIndex];
  sheet(
    '参考相册',
    pic(p, 'photoLarge') +
      '<p class="byline">' +
      labels[p].split(' · ').pop() +
      ' · AI 生成</p>' +
      '<div class="galleryList">' +
      item.gallery
        .map((x, j) => b('photo:' + j, pic(x, 'full'), x === p ? 'picked' : '', '查看第' + (j + 1) + '张'))
        .join('') +
      '</div>' +
      b('ref:' + p, '用这张跟拍', 'primary wide'),
  );
}
function route() {
  sheet(
    '步行去机位',
    pic(item.photo, 'routePic') +
      '<h3>' +
      item.area +
      ' · ' +
      item.title +
      '</h3>' +
      text('机位为示意位置，请以现场开放区域为准。') +
      '<div id="eta">' +
      text(map.estimate(item, origin, mock) + (mock ? '（参考）' : '')) +
      '</div>' +
      '<a class="primary wide" id="routeLink" target="_blank" rel="noopener noreferrer" href="' +
      safe(toAmap(item, true)) +
      '">' +
      i('Navigation', 19) +
      '在高德地图中打开</a>' +
      b('shoot', '查看拍摄参考', 'soft wide'),
  );
  if (!mock && locationOkay && settings.web) {
    const result = $('#eta');
    json('/api/walk', { origin: origin.join(','), point: item.pos.join(',') })
      .then((z) => {
        if (result.isConnected) result.textContent = '步行约 ' + z.minutes + ' 分钟 · ' + z.meters + ' 米';
      })
      .catch(() => {});
  }
}
function setup() {
  sheet(
    '高德 JS 地图',
    text(
      '仅在本机设置。填写本项目的「Web 端（JS API）」Key 和安全密钥，保存后重新载入。安全密钥仅保存在服务端。',
    ) +
      '<form id="mapForm"><label>JS Key<input required type="password" autocomplete="off" name="key"></label><label>安全密钥<input required type="password" autocomplete="off" name="code"></label><button class="primary wide" type="submit">保存并刷新</button></form>',
  );
  $('#mapForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await json('/api/setup-map', Object.fromEntries(new FormData(e.target)));
      location.reload();
    } catch {
      toast('保存失败，请核对配置');
    }
  };
}
let locating = false;
async function locate() {
  if (locating) return;
  locating = true;
  const prior = $('#panel').firstElementChild;
  toast('正在获取当前位置…');
  try {
    const r = await map.locate();
    if (
      prior !== $('#panel').firstElementChild ||
      shooting ||
      discover.active() ||
      (!$('#modal').hidden && !$('#modal').classList.contains('closing'))
    )
      return;
    origin = r.pos;
    mock = false;
    locationOkay = r.converted;
    approx = !r.converted;
    favorites = false;
    detail = false;
    show({ recenter: origin, zoom: 15 });
    if (settings.web && locationOkay) {
      $('#toast').hidden = true;
      discover.district('local', origin);
    } else toast(approx ? '当前为粗略定位，地图坐标可能存在偏差' : '已按当前位置更新', 3700);
  } catch (e) {
    toast(e.message);
  } finally {
    locating = false;
  }
}
function startCamera(point, photo) {
  dismiss();
  shooting = true;
  $('#toast').hidden = true;
  $('#explore').hidden = true;
  $('#capture').hidden = false;
  openCamera(point, photo, settings);
  reveal($('#capture'), 0, 26);
}
function handle(a) {
  const [action, val] = a.split(':');
  if (action === 'dismiss') {
    if (shooting) cameraAction('again');
    else {
      discover.cancel();
      dismiss();
    }
    return;
  }
  if (shooting && action !== 'leave') {
    cameraAction(action, val);
    return;
  }
  if (action === 'sp') {
    discover.action(val, a.split(':')[2]);
    return;
  }
  if (action === 'tilt') {
    map.toggleTilt();
    return;
  }
  dismiss();
  switch (action) {
    case 'base':
      raw = !raw;
      show();
      break;
    case 'back':
      detail = false;
      show();
      break;
    case 'pin':
      detailFor(places.find((s) => s.id === val));
      break;
    case 'detail':
      detailFor(item);
      break;
    case 'save':
      save();
      break;
    case 'range':
      sheet(
        '步行范围',
        [5, 10, 15, 30]
          .map((x) => one('limit:' + x, '步行 ' + x + ' 分钟以内', 'Footprints', limit === x))
          .join('') + text(mock ? '从北外滩参考起点估算。' : '按直线距离估算步行时间。'),
      );
      break;
    case 'genre':
      sheet(
        '想拍什么',
        ['全部', '人像', '日落', '街景', '建筑']
          .map((x, j) =>
            one('type:' + x, x, ['Images', 'User', 'Sun', 'Camera', 'MapPin'][j], filter === x),
          )
          .join(''),
      );
      break;
    case 'where':
      sheet(
        '推荐范围',
        one('locate', '按我的位置推荐', 'LocateFixed', !mock) +
          one('sp:area', '换个地方看看', 'MapPin') +
          one('reset', '上海 · 北外滩', 'MapPin', mock) +
          text('定位由高德转换，按约百米精度推荐附近地点。'),
      );
      break;
    case 'limit':
      limit = Number(val);
      show();
      break;
    case 'type':
      filter = val;
      show();
      break;
    case 'favorites':
      favorites = !favorites;
      show();
      break;
    case 'layers':
      openLayers();
      break;
    case 'layer':
      map.setMode(val);
      show();
      break;
    case 'plus':
      map.changeZoom(1);
      break;
    case 'minus':
      map.changeZoom(-1);
      break;
    case 'reset':
      switchSample();
      break;
    case 'locate':
      locate();
      break;
    case 'qr':
      window.open('/phone', '_blank', 'noopener');
      break;
    case 'devices':
      location.assign('/');
      break;
    case 'setup':
      setup();
      break;
    case 'recent':
      gallery(0);
      break;
    case 'photo':
      gallery(Number(val));
      break;
    case 'large':
      sheet(
        '参考成片',
        pic(ref, 'photoLarge') +
          text(galleryGuides[ref]?.align || item.align) +
          b('shoot', '用这张跟拍', 'primary wide'),
      );
      break;
    case 'when':
      showSchedule({
        point: { ...item, adcode: '310109' },
        kind: photoLight(ref),
        action: 'route',
        actionLabel: '查看机位路线',
      });
      break;
    case 'route':
      route();
      break;
    case 'ref':
    case 'shoot': {
      if (action === 'ref') ref = val;
      startCamera({ ...item, ...galleryGuides[ref] }, ref);
      break;
    }
    case 'leave':
      closeCamera();
      shooting = false;
      $('#capture').hidden = true;
      $('#explore').hidden = false;
      $('#theme').content = '#eef3fa';
      if (discover.active()) discover.draw(false);
      else show();
      break;
  }
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (el) handle(el.dataset.action);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape')
    handle(
      !$('#modal').hidden
        ? 'dismiss'
        : shooting
          ? 'leave'
          : discover.active()
            ? 'sp:back'
            : detail
              ? 'back'
              : 'base',
    );
});
watchSwipe($('#panel'), (dir) => {
  if (discover.active()) {
    discover.swipe(dir);
    return;
  }
  if (detail && dir === 'down') handle('back');
  else if (!detail && dir === 'up' && candidates().length) handle('detail');
  else if (!detail && ['right', 'left'].includes(dir)) {
    const c = candidates();
    if (!c.length) return;
    changeItem(c[(c.indexOf(item) + (dir === 'left' ? 1 : -1) + c.length) % c.length]);
    show({ side: dir === 'left' ? 1 : -1 });
  }
});
watchSwipe($('#sheet'), (dir) => {
  if (dir === 'down') handle('dismiss');
  else if ($('#sheet .galleryList') && ['right', 'left'].includes(dir))
    gallery(galleryIndex + (dir === 'left' ? 1 : -1));
});
new ResizeObserver(() => {
  if (!shooting) $('#explore').style.setProperty('--sheetH', $('#panel').offsetHeight + 'px');
}).observe($('#panel'));
async function start() {
  const pairing = new URLSearchParams(location.hash.slice(1)).get('pair');
  if (pairing) {
    history.replaceState(null, '', '/');
    try {
      await json('/api/pair', { pair: pairing });
    } catch {
      toast('二维码已过期，请重新扫码');
    }
  }
  Object.assign(settings, await json('/api/settings').catch(() => ({})));
  discover.init(settings, { leave: () => show(), shoot: startCamera });
  if (settings.hosted || (settings.local && settings.phone)) {
    $('#companion').hidden = false;
    if (settings.hosted) $('#phoneLink').href = '/';
    $('#phoneLink').innerHTML = i('QrCode', 17) + '手机扫码';
  }
  show();
  map.init(settings);
}
start();
