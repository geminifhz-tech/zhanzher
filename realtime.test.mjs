import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { alignment, followPose, shouldAnalyze, stableCue } from './public/feedback.mjs';
import { liveEnabled, negotiate } from './realtime.mjs';
import { coach, provider } from './coach.mjs';
import { places, photos } from './public/markers.mjs';
const goal = { x: 0.66, y: 0.35, h: 0.5 };
const p = { head: { x: 0.66, y: 0.35 }, size: 0.5 };
test('只有持续对准才能触发绿色快门，离开或长时间中断必须重来', () => {
  let state = alignment(p, goal, 0);
  for (const t of [130, 280, 400, 560]) state = alignment(p, goal, t, state);
  assert.equal(state.ready, false);
  state = alignment(p, goal, 680, state);
  assert.equal(state.ready, true);
  assert.equal(alignment(null, goal, 720, state).ready, false);
  assert.equal(alignment(p, goal, 1550, state).ready, false);
  assert.equal(alignment({ ...p, head: { x: 0.3, y: 0.4 } }, goal, 720, state).ready, false);
});
test('轻微抖动被平滑，快速移动和新主体应立刻重定向', () => {
  const other = { head: { x: 0.4, y: 0.5 }, size: 0.5 };
  const sm = followPose(p, { head: { x: 0.67, y: 0.36 } }, 90);
  assert.ok(sm.head.x > 0.66 && sm.head.x < 0.67);
  assert.equal(followPose(p, other, 90), other);
  assert.equal(shouldAnalyze({ p }, p, 0.01), false);
  assert.equal(shouldAnalyze({ p }, other, 0.02), true);
  assert.equal(shouldAnalyze({ p }, null, 0.01), true);
  assert.equal(shouldAnalyze({ p }, p, 0.13), true);
});
test('语音只读持续稳定的提示，连续相同提示不反复念', () => {
  let a = stableCue(null, '靠右', 0);
  a = stableCue(a, '靠左', 150);
  assert.equal(a.speak, false);
  a = stableCue(a, '靠左', 650);
  assert.equal(a.speak, true);
  assert.equal(stableCue(a, '靠左', 8700).speak, false);
});
test('每个机位及可选实拍都有完整预览素材', () => {
  for (const s of places)
    for (const id of [s.photo, s.sample || s.photo, ...s.gallery]) assert.ok(photos[id]);
});
test('DeepSeek 只接收双图与拍摄指令，未授权、缺密钥和错误目标被拦截', async () => {
  const old = [process.env.COACH_PROVIDER, process.env.DEEPSEEK_API_KEY];
  try {
    process.env.COACH_PROVIDER = 'deepseek';
    delete process.env.DEEPSEEK_API_KEY;
    assert.equal(provider(), 'off');
    process.env.DEEPSEEK_API_KEY = 'test-only';
    let calls = 0;
    const net = async (url, opt) => {
      calls++;
      assert.equal(url, 'https://api.deepseek.com/chat/completions');
      assert.equal(opt.redirect, 'error');
      const req = JSON.parse(opt.body);
      assert.equal(req.model, 'deepseek-flash');
      assert.equal(req.thinking.type, 'disabled');
      assert.equal(req.response_format.type, 'json_object');
      assert.equal(
        req.messages[0].content.filter(
          (x) => x.type === 'image_url' && x.image_url.url.startsWith('data:image/jpeg'),
        ).length,
        2,
      );
      assert.ok(!opt.body.includes('test-only') && !opt.body.includes('ignored-location'));
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                tip: '对着光侧身',
                zone: 'shoulder',
                personX: 60,
                x: 42,
                y: 26,
                pose: 'turn',
              }),
            },
          },
        ],
      });
    };
    const file =
      'data:image/jpeg;base64,' +
      (await readFile(new URL('demo-assets/reference.jpg', import.meta.url))).toString('base64');
    const input = {
      destination: 'deepseek',
      mode: 0,
      consent: true,
      reference: file,
      frame: file,
      geo: 'ignored-location',
    };
    await assert.rejects(() => coach({ ...input, consent: false }, null, net));
    await assert.rejects(() => coach({ ...input, destination: 'ark' }, null, net));
    assert.equal(calls, 0);
    assert.equal((await coach(input, null, net)).zone, 'shoulder');
    assert.equal(calls, 1);
  } finally {
    ['COACH_PROVIDER', 'DEEPSEEK_API_KEY'].forEach((k, i) => {
      if (old[i] === undefined) delete process.env[k];
      else process.env[k] = old[i];
    });
  }
});
test('实时通话单独授权，只代理限定地址的 SDP 协商，禁用时拒绝', async () => {
  const env = {
    SPOT_LIVE_PROVIDER: 'qwen-rtc',
    DASHSCOPE_WORKSPACE_ID: 'ws-test',
    DASHSCOPE_API_KEY: 'test-only',
  };
  assert.equal(liveEnabled({}), false);
  assert.equal(liveEnabled({ ...env, DASHSCOPE_WORKSPACE_ID: 'malicious.example' }), false);
  const input = {
    destination: 'qwen-rtc',
    consent: true,
    sdp: 'v=0\r\nm=audio 1\r\nm=video 2\r\nm=application 3\r\n',
  };
  let calls = 0;
  const net = async (url, opts) => {
    calls++;
    assert.equal(new URL(url).hostname, 'ws-test.cn-beijing.maas.aliyuncs.com');
    assert.equal(opts.body, input.sdp);
    assert.equal(opts.headers['Content-Type'], 'application/sdp');
    return new Response('v=0\r\n');
  };
  for (const v of [
    { ...input, consent: false },
    { ...input, destination: 'deepseek' },
    { ...input, sdp: 'not-sdp' },
  ]) {
    await assert.rejects(() => negotiate(v, null, net, env));
  }
  await assert.rejects(() => negotiate(input, null, net, {}));
  assert.equal(calls, 0);
  assert.deepEqual(await negotiate(input, null, net, env), { sdp: 'v=0\r\n' });
  assert.equal(calls, 1);
});
