const bound = (v, a, b) => Math.max(a, Math.min(b, v));
const point = (p) =>
  p &&
  (p.visibility ?? 1) > 0.48 &&
  Number.isFinite(p.x) &&
  Number.isFinite(p.y) &&
  p.x >= 0 &&
  p.x <= 1 &&
  p.y >= 0 &&
  p.y <= 1;
const center = (a, b) =>
  point(a) && point(b) ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : point(a) ? a : point(b) ? b : null;
export function body(points) {
  if (!points?.length) return null;
  const head = center(points[7], points[8]) || center(points[0], points[0]);
  const shoulder = center(points[11], points[12]);
  if (!head || !shoulder || shoulder.y <= head.y) return null;
  const feet = center(points[27], points[28]),
    hips = center(points[23], points[24]);
  const hands = center(points[15], points[16]);
  const torso = hips?.y > shoulder.y ? hips.y - shoulder.y : null;
  const size = feet && feet.y > shoulder.y ? feet.y - head.y : torso ? torso * 2.7 : null;
  return {
    head,
    shoulder,
    hips,
    feet,
    hands,
    body: hips ? center(shoulder, hips) : shoulder,
    size,
    full: !!feet,
  };
}
export function bodyGoal(ref, base, mode, advice, reference, aspect = 0.474) {
  const targets = {
    look: [0.68, 0.28, 0.62],
    smile: [0.56, 0.29, 1.04],
    night: [0.24, 0.49, 0.32],
    camera: [0.67, 0.39, 0.46],
  };
  let [x, y, h] = targets[ref] || base;
  // Same subject, two aspect ratios. Let portrait references fine-tune the guide, never inherit image coordinates from unrelated photos.
  if (reference && Math.abs(reference.head.x - x) < 0.18 && Math.abs(reference.head.y - y) < 0.16) {
    x = x * 0.45 + 0.55 * reference.head.x;
    y = y * 0.45 + 0.55 * reference.head.y;
    if (reference.size && reference.full && Math.abs(reference.size - h) < 0.22)
      h = (h + reference.size) / 2;
  }
  // The landscape cover and the portrait guide depict the same shot. Project the
  // guide through the viewport crop at 1x so it stays still when the user zooms.
  if (ref === 'hero' || ref === 'camera') {
    const crop = fit(864, 1824, aspect, 1, 1);
    x = (crop.x + 0.66 * crop.width) / aspect;
    y = crop.y + 0.389 * crop.height;
    h = 0.406 * crop.height;
  }
  if (mode === 2) x = advice ? advice.personX : x > 0.5 ? 0.32 : 0.68;
  if (mode === 3) {
    y = 0.38;
    h = 0.55;
  }
  return { x: bound(x, 0.21, 0.79), y: bound(y, 0.19, 0.62), h: bound(h, 0.26, 1.15) };
}
export function correction(p, goal) {
  if (!p) return null;
  const dx = goal.x - p.head.x,
    dy = goal.y - p.head.y;
  if (p.head.y < 0.075) return { tip: '稍微抬高镜头，给头顶留点空间', point: p.head, dx: 0, dy: 0.12 };
  if (Math.abs(dx) > 0.1)
    return {
      tip: dx > 0 ? '镜头向左转一点，让人靠右' : '镜头向右转一点，让人靠左',
      point: p.shoulder,
      dx,
      dy: 0,
    };
  if (Math.abs(dy) > 0.115)
    return {
      tip: dy > 0 ? '镜头稍微上抬，人物往画面下方移' : '镜头稍微下压，人物往画面上方移',
      point: p.head,
      dx: 0,
      dy,
    };
  if (p.size && p.size > goal.h * 1.45) return { tip: '缩小倍率，给人物多留些空间', point: p.body };
  if (p.full && p.size && p.size < goal.h * 0.62) return { tip: '放大一点，让人物更突出', point: p.body };
  return null;
}
export function anchor(advice, p) {
  if (!advice) return null;
  if (p) {
    if (/手臂|手指|双手|左手|右手|手轻|手放|手搭|将手|抬手|扶发/.test(advice.tip))
      return p.hands || p.shoulder;
    if (/肩|上身|转身|侧身/.test(advice.tip)) return p.shoulder;
    if (/下巴|头部|回眸|转头|侧脸|眼神/.test(advice.tip)) return p.head;
  }
  if (advice.zone === 'none') return null;
  if (advice.zone === 'background') return { x: advice.x, y: advice.y };
  return p?.[advice.zone] || null;
}
export function stale(before, after, movement, age) {
  if (age > 14500 || movement > 0.18) return true;
  if (!before) return false;
  if (!after) return true;
  return Math.hypot(before.head.x - after.head.x, before.head.y - after.head.y) > 0.135;
}
export function diff(a, b) {
  if (!a || !b || a.length !== b.length) return 1;
  let delta = 0;
  for (let i = 0; i < a.length; i += 4)
    delta += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
  return delta / (a.length * 0.75 * 255);
}
export function fit(sw, sh, w, h, zoom, shift = 0) {
  const scale = Math.max(w / sw, h / sh) * zoom;
  const width = sw * scale,
    height = sh * scale;
  return { x: bound((w - width) / 2 + shift * w, w - width, 0), y: (h - height) / 2, width, height };
}
export async function detector() {
  const { FilesetResolver, PoseLandmarker } = await import('/vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks('/wasm');
  const options = {
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.45,
    minPosePresenceConfidence: 0.45,
    minTrackingConfidence: 0.5,
    baseOptions: { modelAssetPath: '/models/pose.task', delegate: 'CPU' },
  };
  const tracker = await PoseLandmarker.createFromOptions(files, options);
  let stamp = 0;
  return {
    track(canvas) {
      stamp = Math.max(stamp + 1, Math.round(performance.now()));
      const result = tracker.detectForVideo(canvas, stamp);
      try {
        return body(result.landmarks?.[0]);
      } finally {
        result.close?.();
      }
    },
    close() {
      tracker.close();
    },
  };
}
export function drawGuide(canvas, { goal, p, adjust, advice, mode, grid, seeOutline, poseChoice, ready }) {
  const ctx = canvas.getContext('2d'),
    w = canvas.width,
    h = canvas.height,
    d = w / 390;
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  if (grid) {
    ctx.beginPath();
    for (const part of [1 / 3, 2 / 3]) {
      ctx.moveTo(w * part, 0);
      ctx.lineTo(w * part, h);
      ctx.moveTo(0, h * part);
      ctx.lineTo(w, h * part);
    }
    ctx.lineWidth = 0.9 * d;
    ctx.strokeStyle = 'rgba(255,255,255,.49)';
    ctx.stroke();
  }
  if (seeOutline) {
    ctx.save();
    const scale = (goal.h * h) / 398;
    ctx.translate(w * goal.x, h * goal.y);
    ctx.scale(scale, scale);
    const look =
      mode === 1
        ? advice?.pose && advice.pose !== 'none'
          ? advice.pose
          : poseChoice % 2
            ? 'hair'
            : 'turn'
        : mode === 3
          ? 'turn'
          : advice?.pose;
    const sketch =
      look === 'hair'
        ? 'M-21 9 Q-27 -36 3 -38 Q31 -39 30 -1 L25 39 L49 71 L64 35 L36 3 Q26 -9 36 -14 L78 26 Q92 38 63 97 Q55 112 33 98 L30 157 L48 227 L38 329 L28 379 L44 395 L11 395 L4 344 L-14 253 L-28 323 L-34 386 L-60 395 L-63 388 L-49 374 L-53 306 L-46 218 L-34 162 L-31 86 L-63 153 Q-75 160 -78 148 L-46 55 L-10 31Z'
        : look === 'turn'
          ? 'M-23 14 Q-35 -38 0 -38 Q28 -37 32 0 L22 37 L44 54 L53 108 L23 154 L49 197 L62 316 L37 332 L48 389 L72 395 L23 395 L6 328 L-6 270 L-30 324 L-31 378 L-49 395 L-73 395 L-52 376 L-51 316 L-44 224 L-36 184 L-20 153 L-53 100 L-40 51 L-9 34Z'
          : 'M-21 10 Q-24 -12 -15 -27 Q-1 -47 23 -35 Q43 -31 47 7 L59 47 L70 65 L52 86 L45 127 L68 213 L112 315 Q109 329 52 340 L43 372 L23 395 L-17 395 L-8 382 L-6 350 L-59 345 L-40 252 L-34 157 L-28 117 L-48 136 L-90 138 Q-105 132 -91 123 L-57 115 L-39 69 Q-39 45 -16 43 L-7 29Z';
    ctx.lineWidth = (2 * d) / scale;
    ctx.setLineDash([(6 * d) / scale, (5 * d) / scale]);
    ctx.strokeStyle = ready ? '#82ffc1' : '#ffffffea';
    ctx.lineJoin = 'round';
    ctx.shadowColor = '#0a1d35a0';
    ctx.shadowBlur = 2 * d;
    ctx.stroke(new Path2D(sketch));
    ctx.restore();
  }
  const mark = adjust?.point || anchor(advice, p);
  if (mark) {
    const px = mark.x * w,
      py = mark.y * h,
      r = 32 * d;
    ctx.save();
    ctx.translate(px, py);
    ctx.strokeStyle = '#ffe475';
    ctx.fillStyle = '#ffdb4514';
    ctx.lineWidth = 2.3 * d;
    ctx.shadowColor = '#392803aa';
    ctx.shadowBlur = 4 * d;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.17, r, -0.17, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fill();
    if (adjust && (adjust.dx || adjust.dy)) {
      ctx.rotate(Math.atan2((adjust.dy || 0) * h, (adjust.dx || 0) * w));
      ctx.beginPath();
      ctx.moveTo(r + 9 * d, 0);
      ctx.lineTo(r + 39 * d, 0);
      ctx.moveTo(r + 30 * d, -9 * d);
      ctx.lineTo(r + 39 * d, 0);
      ctx.lineTo(r + 30 * d, 9 * d);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}
