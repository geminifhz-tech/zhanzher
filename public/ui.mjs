import { present } from './motion.mjs';
export { dismiss, watchSwipe } from './motion.mjs';
import { icons } from '/icons.mjs';
import { photos } from './markers.mjs';
export const $ = (selector) => document.querySelector(selector);
export const safe = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function icon(name, size = 22) {
  return (
    '<svg class="icon" aria-hidden="true" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    (icons[name] || icons.Info)
      .map(
        ([tag, attrs]) =>
          '<' +
          tag +
          ' ' +
          Object.entries(attrs)
            .map(([k, v]) => k + '="' + safe(v) + '"')
            .join(' ') +
          '/>',
      )
      .join('') +
    '</svg>'
  );
}
export function button(action, html, cls = '', label = '') {
  return (
    '<button type="button" data-action="' +
    safe(action) +
    '" class="' +
    cls +
    '" ' +
    (label ? 'aria-label="' + safe(label) + '"' : '') +
    '>' +
    html +
    '</button>'
  );
}
export function image(id, cls = '') {
  const [name, x, y] = photos[id];
  const style =
    name === 'atlas'
      ? 'background-size:300% 200%;background-position:' + x * 50 + '% ' + y * 100 + '%;'
      : '';
  const src = id === 'custom' ? name : '/photos/' + name + '.jpg';
  return (
    '<span class="pic ' +
    cls +
    '" style="background-image:url(' +
    safe(src) +
    ');' +
    style +
    '" aria-hidden="true"></span>'
  );
}
export function avatars(photos) {
  return '<span class="heads">' + photos.map((k) => image(k, 'avatar')).join('') + '</span>';
}
export function sheet(title, html, cls = '') {
  present(
    title,
    '<div class="grip"></div><div class="sheetTitle"><h2>' +
      safe(title) +
      '</h2>' +
      button('dismiss', icon('X', 18), 'circle close', '关闭') +
      '</div>' +
      html,
    cls,
  );
}
let timer;
export function toast(s, ms = 2700) {
  const el = $('#toast');
  clearTimeout(timer);
  el.textContent = s;
  el.hidden = false;
  timer = setTimeout(() => (el.hidden = true), ms);
}
export const json = async (url, payload, signal) => {
  const r = await fetch(
    url,
    payload === undefined
      ? { signal, cache: 'no-store' }
      : {
          signal,
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        },
  );
  if (!r.ok) throw Error(String(r.status));
  return r.json();
};
export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
