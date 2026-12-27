// A fast, local loop updates marks even if a remote request is pending.
export function followPose(last, next, dt = 100) {
  if (!next || !last || dt > 400 || dt < 0) return next;
  const gap = Math.hypot(last.head.x - next.head.x, last.head.y - next.head.y);
  if (gap > 0.14) return next;
  const a = 1 - Math.exp(-Math.max(1, dt) / (gap > 0.03 ? 44 : 100));
  const out = { ...next };
  for (const k of ['head', 'shoulder', 'body', 'hands', 'hips', 'feet']) {
    if (next[k] && last[k])
      out[k] = { x: last[k].x + a * (next[k].x - last[k].x), y: last[k].y + a * (next[k].y - last[k].y) };
  }
  return out;
}
export function alignment(p, goal, now, prev) {
  const off = () => ({ since: null, ready: false, progress: 0, head: null, t: now });
  if (!p || !goal || !p.size) return off();
  const slack = prev?.ready ? 1.35 : 1;
  if (
    Math.abs(p.head.x - goal.x) > 0.065 * slack ||
    Math.abs(p.head.y - goal.y) > 0.07 * slack ||
    Math.abs(p.size / goal.h - 1) > 0.25 * slack
  )
    return off();
  const steady =
    prev?.head && now - prev.t < 400 && Math.hypot(p.head.x - prev.head.x, p.head.y - prev.head.y) < 0.035;
  const since = steady ? (prev.since ?? now) : now;
  const progress = Math.min(1, Math.max(0, (now - since) / 650));
  return { since, ready: progress === 1, progress, head: p.head, t: now };
}
// Changed composition, moved subject, or an explicit request can trigger a fresh suggestion.
export function shouldAnalyze(previous, current, difference) {
  if (!previous || difference > 0.068 || !!previous.p !== !!current) return true;
  if (!current) return false;
  return (
    Math.hypot(current.head.x - previous.p.head.x, current.head.y - previous.p.head.y) > 0.065 ||
    Math.abs((current.size || 0) - (previous.p.size || 0)) > 0.085
  );
}
export function stableCue(previous, tip, now) {
  const same = tip === previous?.tip;
  const since = same ? previous.since : now;
  const speak =
    !!tip &&
    same &&
    now - since >= 360 &&
    now - (previous?.spokenAt ?? -Infinity) >= 3000 &&
    tip !== previous?.spoken;
  return {
    tip,
    since,
    speak,
    spoken: speak ? tip : previous?.spoken,
    spokenAt: speak ? now : previous?.spokenAt,
  };
}
export function voice() {
  const synth = window.speechSynthesis;
  if (!synth || !window.SpeechSynthesisUtterance) return null;
  const local = synth.getVoices().filter((v) => v.localService);
  return local.find((v) => /^zh[-_]CN/i.test(v.lang)) || local.find((v) => /^zh/i.test(v.lang));
}
export function readTip(tip, speaker) {
  if (!speaker || !tip || document.hidden) return;
  const msg = new SpeechSynthesisUtterance(tip);
  msg.voice = speaker;
  msg.lang = speaker.lang;
  msg.rate = 1.08;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(msg);
}
