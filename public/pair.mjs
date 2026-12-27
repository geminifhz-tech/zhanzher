const $ = (id) => document.getElementById(id);
const root = document.documentElement,
  field = $('access'),
  form = $('gate');
const args = new URLSearchParams(location.hash.slice(1));
const ticket = args.get('ticket'),
  legacy = args.get('pair');
if (location.hash || location.pathname !== '/') history.replaceState(null, '', '/');
const numeric = root.dataset.digits === 'on';
if (numeric) {
  field.placeholder = '输入 8 位访问码';
  field.inputMode = 'numeric';
  field.maxLength = 16;
}
// The cover is a manually browsed triptych. The brighter matched shot is reserved for the QR.
const scenes = [...document.querySelectorAll('[data-id]')];
const day = scenes.pop();
const main = $('entry'),
  gallery = document.querySelector('.gallery');
let index = 0,
  coverVersion = 0,
  view = 'entry';
function loadPhoto(picture) {
  const img = picture.querySelector('img');
  for (const item of picture.querySelectorAll('[data-src]')) {
    if (item === img) img.src = item.dataset.src;
    else item.srcset = item.dataset.src;
    delete item.dataset.src;
  }
  if (img.complete && img.naturalWidth) return Promise.resolve();
  if (img.complete && img.currentSrc && !img.naturalWidth) {
    // A failed slide remains selectable. Restore the source to retry on demand.
    img.setAttribute('src', img.getAttribute('src'));
  }
  return img.decode
    ? img.decode()
    : new Promise((resolve, reject) => {
        img.addEventListener('load', resolve, { once: true });
        img.addEventListener('error', reject, { once: true });
      });
}
async function cover(next) {
  const version = ++coverVersion;
  const authenticated = root.dataset.auth === 'on';
  const shot = authenticated ? day : scenes[next];
  main.removeAttribute('data-unavailable');
  // Keep the code legible even if the second photograph stalls on a cellular network.
  if (authenticated && !shot.querySelector('img').naturalWidth) main.dataset.waiting = 'true';
  try {
    await loadPhoto(shot);
  } catch {
    if (version !== coverVersion) return;
    if (!authenticated && next !== index) {
      $('photoStatus').textContent = '照片加载失败，请重试';
      return;
    }
    main.dataset.unavailable = 'true';
  }
  if (version !== coverVersion) return;
  main.removeAttribute('data-waiting');
  index = next;
  for (const p of [...scenes, day]) p.classList.toggle('current', p === shot);
  root.dataset.scene = shot.dataset.id;
  $('place').textContent = shot.dataset.location;
  $('sceneTitle').textContent = shot.dataset.title;
  $('number').textContent = String(index + 1).padStart(2, '0');
  main.style.setProperty('--index', String(index));
  $('photoStatus').textContent = '';
}
function changePhoto(delta) {
  if (root.dataset.auth === 'on' || view === 'guide') return;
  cover((index + delta + scenes.length) % scenes.length);
}
function showView(mode) {
  view = mode;
  main.dataset.view = view;
  const guide = view === 'guide',
    viewer = view === 'photo',
    ready = root.dataset.auth === 'on';
  $('guide').hidden = !guide;
  $('guideBtn').setAttribute('aria-expanded', String(guide));
  $('guideBtn').setAttribute('aria-label', guide ? '关闭指南' : '使用指南');
  $('guideBtn').querySelector('span').textContent = guide ? '关闭指南' : '使用指南';
  document.querySelector('.brand').setAttribute('aria-hidden', String(viewer));
  $('guideBtn').hidden = viewer;
  $('viewerBtn').hidden = guide;
  $('viewerBtn').setAttribute('aria-pressed', String(viewer));
  $('viewerBtn').title = viewer ? '返回入口' : '只看照片';
  $('viewerBtn').setAttribute('aria-label', $('viewerBtn').title);
  $('photoInfo').hidden = !viewer;
  $('logout').hidden = !ready || guide || viewer;
  $('welcome').hidden = ready || viewer || guide;
  $('choice').hidden = !ready || viewer || guide;
  gallery.hidden = ready || guide;
  document.querySelector('.counter').hidden = gallery.hidden || viewer;
}
function guideView() {
  const open = view !== 'guide';
  showView(open ? 'guide' : 'entry');
  if (!open) $('guideBtn').focus({ preventScroll: true });
}
$('guideBtn').onclick = $('backToEntry').onclick = guideView;
$('viewerBtn').onclick = () => showView(view === 'photo' ? 'entry' : 'photo');
$('prev').onclick = () => changePhoto(-1);
$('next').onclick = () => changePhoto(1);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && view !== 'entry') {
    if (view === 'guide') guideView();
    else showView('entry');
    return;
  }
  if (e.target === field || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') changePhoto(e.key === 'ArrowRight' ? 1 : -1);
});
let swipe;
main.addEventListener(
  'touchstart',
  (e) => {
    swipe = e.touches.length === 1 && !e.target.closest('input,button,a') ? e.touches[0] : null;
  },
  { passive: true },
);
main.addEventListener(
  'touchend',
  (e) => {
    if (!swipe) return;
    const dx = e.changedTouches[0].clientX - swipe.clientX,
      dy = e.changedTouches[0].clientY - swipe.clientY;
    swipe = null;
    if (Math.abs(dx) > 54 && Math.abs(dx) > 1.6 * Math.abs(dy)) changePhoto(dx < 0 ? 1 : -1);
  },
  { passive: true },
);
main.addEventListener(
  'touchcancel',
  () => {
    swipe = null;
  },
  { passive: true },
);
const compact = matchMedia('(max-width:720px), (max-aspect-ratio:4/5), (pointer:coarse)');
function linkLabel() {
  $('web').querySelector('span').textContent = compact.matches ? '在本机打开' : '在电脑上打开';
  document.querySelector('.caption strong').textContent = compact.matches ? '其他手机扫码' : '手机扫码打开';
}
linkLabel();
compact.addEventListener?.('change', linkLabel);
let timer,
  expires = 0,
  epoch = 0;
async function request(path, data) {
  const r = await fetch(path, {
    method: data ? 'POST' : 'GET',
    headers: data ? { 'Content-Type': 'application/json' } : {},
    body: data ? JSON.stringify(data) : undefined,
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
  });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}
function setStage(name) {
  main.removeAttribute('data-waiting');
  root.dataset.auth = name === 'choice' ? 'on' : 'off';
  $('gate').hidden = name !== 'gate';
  $('pending').hidden = name !== 'pending';
  showView('entry');
  if (
    root.dataset.scene !== (name === 'choice' ? day : scenes[index]).dataset.id ||
    main.dataset.unavailable ||
    !main.querySelector('.current')
  )
    cover(index);
  else ++coverVersion;
}
function clearQR() {
  ++epoch;
  clearTimeout(timer);
  expires = 0;
  $('pass').hidden = true;
  $('pass').removeAttribute('src');
}
function enter(message = '') {
  clearQR();
  setStage('gate');
  $('error').textContent = message;
  field.value = '';
  field.type = 'password';
  field.removeAttribute('aria-invalid');
  form.style.removeProperty('--progress');
  $('reveal').setAttribute('aria-pressed', 'false');
  $('reveal').setAttribute('aria-label', '显示访问码');
}
function stopQR(message) {
  clearQR();
  $('qrMessage').textContent = message;
  $('qrMessage').hidden = $('refresh').hidden = false;
  $('expiry').textContent = '';
}
async function status(id) {
  if (id !== epoch || document.hidden) return;
  if (Date.now() >= expires) {
    stopQR('二维码已过期');
    return;
  }
  try {
    const info = await request('/api/phone-pass');
    if (id !== epoch) return;
    if (info.status !== 'ready') {
      stopQR(info.status === 'opened' ? '已在手机上打开' : '二维码已过期');
      return;
    }
  } catch (e) {
    if (id !== epoch) return;
    if (e.message === '401') {
      enter('访问已过期，请重新输入访问码');
      return;
    }
  }
  timer = setTimeout(() => status(id), Math.max(0, Math.min(6000, expires - Date.now())));
}
async function choices() {
  clearQR();
  setStage('choice');
  const id = epoch;
  $('refresh').hidden = true;
  $('qrMessage').hidden = false;
  $('qrMessage').textContent = '正在生成二维码…';
  $('expiry').textContent = '';
  try {
    const info = await request('/api/phone-pass', {});
    if (id !== epoch) return;
    expires = Date.now() + info.ttl;
    $('pass').src = info.qr;
    $('pass').hidden = false;
    $('qrMessage').hidden = true;
    $('expiry').textContent = Math.max(1, Math.ceil(info.ttl / 60000)) + ' 分钟内有效';
    timer = setTimeout(() => status(id), Math.min(4500, info.ttl));
  } catch (e) {
    if (id !== epoch) return;
    if (e.message === '401') enter('访问已过期，请重新输入访问码');
    else stopQR(e.message === '429' ? '请稍后刷新' : '二维码加载失败');
  }
}
async function authenticate(data, direct = false) {
  if ($('continue').disabled) return;
  $('error').textContent = '';
  $('continue').disabled = true;
  $('continue').querySelector('span').textContent = '验证中…';
  try {
    await request('/api/pair', data);
    field.value = '';
    if (direct) location.replace('/map');
    else await choices();
  } catch (error) {
    const message =
      error.message === '429'
        ? '尝试次数过多，请稍后再试'
        : error.message === '401'
          ? direct
            ? '二维码已失效，请刷新后重扫或输入访问码'
            : '访问码有误，请重新输入'
          : '网络暂不可用，请重试';
    if (direct && root.dataset.auth === 'on') {
      location.replace('/map');
      return;
    }
    enter(message);
    if (!direct) {
      field.setAttribute('aria-invalid', 'true');
      field.focus();
    }
  } finally {
    $('continue').disabled = false;
    $('continue').querySelector('span').textContent = '进入';
  }
}
field.addEventListener('input', () => {
  field.removeAttribute('aria-invalid');
  $('error').textContent = '';
  form.style.setProperty(
    '--progress',
    numeric ? Math.min(1, field.value.replace(/[^0-9]/g, '').length / 8) : 1,
  );
  if (field.value.length >= 3 && day.querySelector('[data-src]')) loadPhoto(day).catch(() => {});
});
form.addEventListener('submit', (event) => {
  event.preventDefault();
  const code = field.value.trim().replace(/[\s-]/g, '');
  if (numeric && !/^\d{8}$/.test(code)) {
    $('error').textContent = '请输入 8 位数字访问码';
    field.setAttribute('aria-invalid', 'true');
    field.focus();
    return;
  }
  field.blur();
  authenticate({ pair: code });
});
$('reveal').onclick = () => {
  const show = field.type === 'password';
  field.type = show ? 'text' : 'password';
  $('reveal').setAttribute('aria-pressed', String(show));
  $('reveal').setAttribute('aria-label', show ? '隐藏访问码' : '显示访问码');
};
$('refresh').onclick = choices;
$('logout').onclick = async () => {
  try {
    await request('/api/logout', {});
    enter();
  } catch (error) {
    if (error.message === '401') enter();
    else stopQR('退出失败，请重试');
  }
};
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && expires) {
    clearTimeout(timer);
    status(epoch);
  }
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});
$('sceneTitle').textContent = scenes[0].dataset.title;
if (ticket || legacy) {
  $('guideBtn').hidden = true;
  $('viewerBtn').hidden = true;
  authenticate(ticket ? { ticket } : { pair: legacy }, true);
} else if (root.dataset.auth === 'on') {
  scenes[0].classList.remove('current');
  choices();
} else enter();
