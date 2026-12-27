// Keep map canvases mounted. Only composite the moving surfaces, never snapshot a camera feed.
const byId = (id) => document.getElementById(id);
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const active = new WeakMap(),
  drag = new WeakMap();
const move = (x, y) => 'translate3d(' + x + 'px,' + y + 'px,0)';
const damped = (t, k, w) => 1 - Math.exp(-k * t) * (Math.cos(w * t) + (k / w) * Math.sin(w * t));
function play(el, frames, duration, easing = 'linear', done) {
  if (!el) return;
  active.get(el)?.cancel();
  if (reduced() || !el.animate) {
    done?.();
    return;
  }
  const anim = el.animate(frames, { duration, easing, fill: 'backwards' });
  active.set(el, anim);
  anim.onfinish = () => {
    if (active.get(el) !== anim) return;
    active.delete(el);
    done?.();
  };
}
function settle(el, x, y, ms = 420, fade = false) {
  const frames = Array.from({ length: 33 }, (_, i) => {
    const r = i === 32 ? 0 : 1 - damped(i / 32, 8, Math.abs(y) > 120 ? 5.4 : 7.8);
    return { transform: move(x * r, y * r), ...(fade ? { opacity: 1 - 0.45 * Math.max(0, r) } : {}) };
  });
  play(el, frames, ms);
}
export function reveal(el, dx = 0, dy = 9) {
  if (el) settle(el, dx, dy, 340, true);
}
export function changeSwitch(el, on) {
  if (el) settle(el, on ? -17 : 17, 0, 315);
}
export function beforePanel() {
  const panel = byId('panel'),
    old = panel.getBoundingClientRect(),
    root = byId('explore');
  const state = root.className,
    previous = panel.querySelector('.resultTabs .chosen'),
    from = previous?.getBoundingClientRect();
  const oldImage = panel.querySelector('.cover,.hero .pic');
  const pic = oldImage?.getBoundingClientRect(),
    src = oldImage?.getAttribute('style');
  const stage = byId('mapWrap'),
    bottom = stage.parentElement.clientHeight - stage.offsetHeight;
  const gesture = drag.get(panel);
  drag.delete(panel);
  panel.style.transform = '';
  return (direction = 0) => {
    const next = root.className,
      more = next === 'detail',
      enter = state !== next;
    const h = panel.offsetHeight;
    root.style.setProperty('--sheetH', h + 'px');
    // During expansion keep the old map under the sliding panel. Resize WebGL only once.
    clearTimeout(stage._release);
    stage.style.bottom = '';
    active.get(stage)?.cancel();
    if (!h || !old.height || reduced()) return;
    // A drag may have been released during an earlier spring.
    active.get(panel)?.cancel();
    if (h > bottom + 60 && enter) {
      stage.style.bottom = bottom + 'px';
      const shift = (h - bottom) / 2;
      play(
        stage,
        [{ transform: move(0, 0) }, { transform: move(0, -shift) }],
        325,
        'cubic-bezier(.2,.75,.25,1)',
      );
      stage._release = setTimeout(() => {
        stage.style.bottom = '';
        active.get(stage)?.cancel();
      }, 315);
    }
    if (enter) {
      reveal(byId('top'), 0, -16);
      reveal(byId('mapTools'), 16, 0);
    }
    const dy = h - old.height + (gesture?.y || 0);
    if (dy > 24) settle(panel, 0, dy, 495);
    else if (dy < -24) settle(panel, 0, Math.max(-45, dy * 0.15), 390, true);
    else if (enter) reveal(panel, 0, 20);
    const side = -Math.sign(gesture?.x || 0) || direction;
    if (side && !enter) {
      // The segmented control stays put while the content follows swipe direction.
      const tab = panel.querySelector('.resultTabs .chosen');
      if (from && tab) settle(tab, from.left - tab.getBoundingClientRect().left, 0, 325);
      for (const el of panel.children) {
        if (el.matches('.grip,.resultTabs,.planButtons') || el.querySelector('.resultTabs')) continue;
        reveal(el, side * (next === 'browse' ? 70 : 33), 0);
      }
    }
    const target = panel.querySelector('.cover,.hero .pic');
    if (!enter || !pic || !target || src !== target.getAttribute('style') || !pic.width || !pic.height)
      return;
    // Match a thumbnail to its full frame in screen coordinates and let it settle into place.
    const bounds = byId('screen').getBoundingClientRect(),
      rect = target.getBoundingClientRect();
    const endTop = rect.top - (panel.getBoundingClientRect().top - (bounds.bottom - h));
    const floating = target.cloneNode(false);
    floating.className = 'pic movingPhoto';
    Object.assign(floating.style, {
      left: rect.left - bounds.left + 'px',
      top: endTop - bounds.top + 'px',
      width: rect.width + 'px',
      height: rect.height + 'px',
    });
    byId('screen').append(floating);
    const x = pic.left - rect.left,
      y = pic.top - endTop;
    play(
      floating,
      [
        {
          transform: move(x, y) + ' scale(' + pic.width / rect.width + ',' + pic.height / rect.height + ')',
          opacity: 1,
        },
        { transform: move(0, 0) + ' scale(1)', opacity: 1, offset: 0.8 },
        { transform: move(0, 0), opacity: 0 },
      ],
      more ? 435 : 335,
      'cubic-bezier(.18,.76,.22,1)',
      () => floating.remove(),
    );
  };
}

export function present(title, body, cls) {
  const modal = byId('modal'),
    sheet = byId('sheet'),
    scrim = modal.querySelector('.scrim');
  const fresh = modal.hidden,
    prev = sheet.getBoundingClientRect(),
    changed = sheet.querySelector('h2')?.textContent !== title;
  const before = sheet.querySelector('.galleryList .picked'),
    pos = before?.offsetLeft;
  const closing = modal.classList.contains('closing');
  active.get(sheet)?.cancel();
  active.get(scrim)?.cancel();
  modal.classList.remove('closing');
  modal.hidden = false;
  modal.inert = false;
  sheet.style.transform = '';
  scrim.style.opacity = '';
  drag.delete(sheet);
  sheet.className = 'safe-bottom ' + cls;
  sheet.innerHTML = body;
  sheet.scrollTop = 0;
  if (fresh || closing) {
    play(scrim, [{ opacity: 0 }, { opacity: 1 }], 255, 'ease-out');
    settle(sheet, 0, sheet.offsetHeight + 8, 490);
  } else if (changed) {
    const dy = sheet.offsetHeight - prev.height;
    settle(sheet, 0, Math.min(130, Math.max(-42, dy || 18)), 380, true);
  } else if (before) {
    const diff = sheet.querySelector('.galleryList .picked')?.offsetLeft - pos;
    reveal(sheet.querySelector('.photoLarge'), Math.sign(diff || 0) * 50, 0);
  }
}
export function dismiss() {
  const modal = byId('modal');
  if (modal.hidden || modal.classList.contains('closing')) return;
  const sheet = byId('sheet'),
    scrim = modal.querySelector('.scrim');
  const y = sheet.getBoundingClientRect().top - (modal.getBoundingClientRect().bottom - sheet.offsetHeight);
  modal.classList.add('closing');
  modal.inert = true;
  drag.delete(sheet);
  play(scrim, [{ opacity: getComputedStyle(scrim).opacity }, { opacity: 0 }], 205, 'ease-out');
  sheet.style.transform = '';
  scrim.style.opacity = '';
  play(
    sheet,
    [{ transform: move(0, y) }, { transform: move(0, sheet.offsetHeight + 14) }],
    215,
    'cubic-bezier(.3,.03,.62,1)',
    () => {
      if (!modal.classList.contains('closing')) return;
      modal.hidden = true;
      modal.classList.remove('closing');
      sheet.replaceChildren();
    },
  );
}

// Travel is measured from the finger. A short fast flick and a deliberate long drag
// both commit. Native scrolling, editable fields and the landmark alignment tool win.
export function watchSwipe(el, cb) {
  const sheet = el.id === 'sheet',
    scrim = sheet && el.parentElement.querySelector('.scrim');
  let start,
    blockUntil = 0;
  function begin(p, e) {
    if (
      e.target.closest('input,select,textarea,a,#markFrame,summary,.lightOptions,[role=switch]') ||
      el.closest('.closing')
    )
      return;
    const grip = e.target.closest('.grip,.sheetTitle');
    if (!grip && el.scrollTop > 0) return;
    start = {
      x: p.clientX,
      y: p.clientY,
      grip,
      t: performance.now(),
      target: el.firstElementChild,
      side: sheet ? !!el.querySelector('.galleryList') : !!el.querySelector('.preview,.resultTabs'),
      up:
        !sheet &&
        !!el.querySelector('.preview,.resultTabs') &&
        (grip || el.scrollHeight <= el.clientHeight + 1),
      down:
        sheet ||
        el.parentElement.classList.contains('detail') ||
        !!el.querySelector('.resultTabs,.planButtons'),
    };
  }
  function track(p, e) {
    if (!start) return;
    if (start.target !== el.firstElementChild) {
      end(true);
      return;
    }
    const dx = p.clientX - start.x,
      dy = p.clientY - start.y;
    if (!start.axis) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 7) return;
      const horizontal = Math.abs(dx) > Math.abs(dy) * 1.2;
      if (horizontal ? !start.side : dy < 0 ? !start.up : !start.down) {
        start = null;
        return;
      }
      start.axis = horizontal ? 'x' : 'y';
      active.get(el)?.cancel();
    }
    if (e.cancelable) e.preventDefault();
    const x = start.axis === 'x' ? dx * 0.56 : 0;
    const y =
      start.axis === 'y' ? (dy > 0 ? Math.min(dy, el.offsetHeight * 0.86) : -Math.min(90, -dy * 0.56)) : 0;
    drag.set(el, { x, y });
    start.distance = start.axis === 'x' ? dx : dy;
    if (!reduced()) {
      el.style.transform = move(x, y);
      if (sheet) scrim.style.opacity = String(1 - Math.max(0, y) / el.offsetHeight);
      else if (y > 0 || start.stage) {
        // Resize once at drag start. Keep the map centered behind the moving sheet.
        const stage = (start.stage ??= byId('mapWrap'));
        clearTimeout(stage._release);
        active.get(stage)?.cancel();
        stage.style.bottom = '0px';
        stage.style.transform = move(0, (Math.max(0, y) - el.offsetHeight) / 2);
      }
    }
  }
  function end(cancel = false) {
    const s = start;
    start = null;
    if (!s?.axis) return;
    if (s.target !== el.firstElementChild) cancel = true;
    if (s.stage) {
      s.stage.style.transform = '';
      s.stage.style.bottom = '';
    }
    blockUntil = performance.now() + 240;
    const distance = Math.abs(s.distance),
      speed = distance / Math.max(1, performance.now() - s.t);
    const horizontal = s.axis === 'x',
      amount = horizontal ? 54 : Math.min(105, el.offsetHeight * 0.22);
    if (!cancel && (distance >= amount || (distance >= 22 && speed > 0.46))) {
      cb(horizontal ? (s.distance > 0 ? 'right' : 'left') : s.distance > 0 ? 'down' : 'up');
    }
    const rest = drag.get(el);
    if (rest) {
      el.style.transform = '';
      drag.delete(el);
      if (sheet) {
        const from = scrim.style.opacity;
        scrim.style.opacity = '';
        if (from) play(scrim, [{ opacity: from }, { opacity: 1 }], 180);
      }
      settle(el, rest.x, rest.y, 350);
    }
  }
  el.addEventListener('touchstart', (e) => (e.touches.length === 1 ? begin(e.touches[0], e) : end(true)), {
    passive: true,
  });
  el.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length === 1) track(e.touches[0], e);
    },
    { passive: false },
  );
  el.addEventListener('touchend', () => end(), { passive: true });
  el.addEventListener('touchcancel', () => end(true), { passive: true });
  el.addEventListener(
    'click',
    (e) => {
      if (performance.now() < blockUntil && e.detail) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button === 0 && e.target.closest('.grip')) {
      begin(e, e);
      if (start) el.setPointerCapture(e.pointerId);
    }
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && el.hasPointerCapture(e.pointerId)) track(e, e);
  });
  el.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'mouse') end();
  });
  el.addEventListener('pointercancel', (e) => {
    if (e.pointerType === 'mouse') end(true);
  });
}
