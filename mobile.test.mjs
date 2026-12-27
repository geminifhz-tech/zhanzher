import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { hostedAccess } from './access.mjs';
import { body, correction, diff, fit, bodyGoal, stale, anchor } from './public/pose.mjs';
import { meters, places, world, lnglat, toAmap } from './public/markers.mjs';
import { parseAdvice, coach } from './coach.mjs';
const person = { head: { x: 0.25, y: 0.3 }, shoulder: { x: 0.27, y: 0.36 }, body: { x: 0.28, y: 0.49 } };
test('手机导引的裁切和标注使用同一套坐标', () => {
  const fit1 = fit(864, 1824, 393, 852, 1);
  assert.ok(Math.abs(fit1.height - 852) < 0.001);
  for (const w of [320, 393, 450, 585]) {
    const goal = bodyGoal('hero', [0.68, 0.395, 0.46], 0, null, null, w / 852);
    assert.ok(goal.x > 0.6 && goal.x < 0.73);
    assert.ok(goal.y > 0.29 && goal.y < 0.43);
    assert.ok(goal.y + goal.h < 1);
  }
  assert.ok(fit(900, 1500, 380, 830, 2).width > fit(900, 1500, 380, 830, 1).width);
});
test('姿态可见性不足时不画人物问题圈，检测到人时追踪真实肩膀', () => {
  assert.equal(body([]), null);
  const k = Array.from({ length: 33 }, () => ({ x: 0.4, y: 0.3, visibility: 0 }));
  k[7] = { x: 0.28, y: 0.2, visibility: 1 };
  assert.equal(body(k), null);
  k[11] = { x: 0.3, y: 0.31, visibility: 1 };
  const p = body(k);
  assert.equal(p.shoulder.y, 0.31);
  assert.equal(anchor({ zone: 'head', tip: '放松肩膀' }, p), p.shoulder);
  assert.equal(anchor({ zone: 'head', tip: '侧脸朝向光' }, null), null);
});
test('方向提示遵从图像坐标并优先解决人物位置', () => {
  const hint = correction(person, { x: 0.67, y: 0.33, h: 0.49 });
  assert.ok(hint.dx > 0);
  assert.match(hint.tip, /靠右/);
  assert.equal(correction(null, { x: 0.7, y: 0.5 }), null);
  assert.equal(correction(person, { x: 0.27, y: 0.33, h: 0.4 }), null);
});
test('旧帧、明显换景或人物移动后丢弃模型结果', () => {
  assert.ok(stale(person, null, 0.01, 1200));
  assert.ok(stale(person, person, 0.01, 22000));
  assert.ok(stale(person, { head: { x: 0.7, y: 0.8 } }, 0, 1900));
  assert.equal(stale(person, person, 0, 2100), false);
  assert.equal(diff([0, 0, 0, 255], [255, 255, 255, 255]), 1);
});
test('示例点经纬度投影可逆，地图跳转采用官方 HTTPS', () => {
  for (const p of places) {
    const a = lnglat(world(p.pos, 15), 15);
    assert.ok(meters(a, p.pos) < 1);
    assert.equal(new URL(toAmap(p)).hostname, 'uri.amap.com');
    const route = new URL(toAmap(p, true));
    assert.equal(route.pathname, '/navigation');
    assert.equal(route.searchParams.get('mode'), 'walk');
    assert.equal(route.searchParams.get('from'), null);
    assert.ok(route.searchParams.get('to').endsWith('（机位示意）'));
  }
});
test('部署要求 HTTPS，并使用安全的会话 Cookie', () => {
  assert.throws(() => hostedAccess('http://example.org', 'example-testing'));
  assert.throws(() => hostedAccess('https://example.org', '1'));
  const gate = hostedAccess('https://example.org', 'example-testing');
  assert.equal(gate.pair('x'), null);
  const cookie = gate.pair('example-testing');
  assert.match(cookie, /Secure; HttpOnly; SameSite=Strict/);
  assert.ok(gate.paired({ headers: { cookie: cookie.split(';')[0] } }));
  assert.ok(!gate.paired({ headers: {} }));
});
const good = {
  tip: '微微侧身，放松肩膀',
  seen: '窗户',
  zone: 'shoulder',
  x: 55,
  y: 38,
  personX: 67,
  pose: 'turn',
};
test('指令经字段和范围校验，拒绝危险移动或虚假格式', () => {
  assert.throws(() => parseAdvice(JSON.stringify({ ...good, tip: '请到栏杆外' })));
  assert.throws(() => parseAdvice('{}'));
  assert.equal(parseAdvice(JSON.stringify({ ...good, personX: 102 })).personX, 0.8);
});
test('火山方舟必须按用户同意的目的地调用，禁止隐式切换，仅发送双图和受限文本', async () => {
  const keys = ['COACH_PROVIDER', 'ARK_API_KEY', 'ARK_MODEL'];
  const old = keys.map((k) => process.env[k]);
  try {
    process.env.COACH_PROVIDER = 'ark';
    process.env.ARK_API_KEY = 'fake';
    process.env.ARK_MODEL = 'snapshot-test';
    const file =
      'data:image/jpeg;base64,' +
      (await readFile(new URL('demo-assets/reference.jpg', import.meta.url))).toString('base64');
    const input = {
      mode: 1,
      frame: file,
      reference: file,
      consent: true,
      destination: 'ark',
      author: 'omitted-user',
    };
    let calls = 0;
    const respond = async (url, opts) => {
      calls++;
      assert.equal(new URL(url).hostname, 'ark.cn-beijing.volces.com');
      assert.equal(
        JSON.parse(opts.body).messages[0].content.filter((x) => x.type === 'image_url').length,
        2,
      );
      assert.ok(!opts.body.includes('omitted-user'));
      return Response.json({ choices: [{ message: { content: JSON.stringify(good) } }] });
    };
    await assert.rejects(() => coach({ ...input, consent: false }, null, respond));
    await assert.rejects(() => coach({ ...input, destination: 'ollama' }, null, respond));
    await assert.rejects(() => coach({ ...input, frame: 'https://example.org/1.jpg' }, null, respond));
    assert.equal(calls, 0);
    assert.equal((await coach(input, null, respond)).tip, good.tip);
    assert.equal(calls, 1);
  } finally {
    keys.forEach((k, j) => {
      if (old[j] === undefined) delete process.env[k];
      else process.env[k] = old[j];
    });
  }
});
