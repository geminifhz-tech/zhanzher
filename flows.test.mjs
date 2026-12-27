import test from 'node:test';
import assert from 'node:assert/strict';
import K from './core.js';
import { vision, walk, weather } from './providers.mjs';
const text = '地点：桥洞\n入口：东门\n拍摄者：白线内侧\n人物：长椅旁\n背景：桥\n拍法：竖拍';
const local = { local: true, cloud: false };
const item = K.collect({ id: 'u', name: '甲', text, shot: '2024-04-01', published: '2024-04-02' }, local);
const raw = { ...K.rules(item)[0], id: 's', item };
const good = { verified: true, point: '120.123456,30.123456' };
const row = K.review(raw, raw.data, good);
test('作者投稿、授权包使用相同字段，允许一文多机位', () => {
  const alt = K.manifest({ ref: 'p', guide: text, credit: '乙', cloud: true }, local);
  assert.deepEqual(K.rules(alt)[0].data, raw.data);
  assert.equal(alt.consent.cloud, false);
  const two = K.rules({ ...alt, text: text + '\n---\n地点：山门\n背景：松树' });
  assert.equal(two.length, 2);
  assert.equal(two[1].data.place, '山门');
  assert.equal(two[1].data.camera, '');
});
test('缺少授权时不接受素材，纯分享链接不能充当攻略', () => {
  assert.throws(() => K.collect({ text }, { local: false }));
  assert.throws(() => K.manifest({ guide: 'https://xhslink.com/example' }, local));
  assert.throws(() => K.draft({}, item, '视觉模型'));
});
test('模型传来的精确坐标、审核状态、伪造引文均不能生效', () => {
  const x = K.draft(
    { ...raw.data, quote: '不存在的引文', point: good.point, status: 'ready' },
    { ...item, consent: { ...local, cloud: true } },
    '视觉模型',
  );
  assert.equal(x.quote, '');
  assert.equal(x.status, 'review');
  assert.equal(x.point, undefined);
  assert.equal(K.nav(x), null);
});
test('只有背景的攻略不能启用导航，审核与入口坐标分开校验', () => {
  assert.throws(() => K.review(raw, { place: '桥', backdrop: '河' }, good), /入口/);
  assert.throws(() => K.review(raw, { ...raw.data, camera: '未知' }, good), /拍摄者/);
  assert.throws(() => K.review(raw, raw.data, { ...good, verified: false }));
  assert.equal(K.nav(K.review(raw, raw.data, { verified: true })), null);
  assert.equal(K.nav({ ...row, demo: true }), null);
  const url = new URL(K.nav(row));
  assert.equal(url.origin, 'https://uri.amap.com');
  assert.equal(url.searchParams.get('mode'), 'walk');
  assert.equal(url.searchParams.get('to'), good.point + ',东门');
});
test('拒绝异常坐标、无效日期、倒置或未来日期', () => {
  for (const x of ['', '30,120', '0,0', '181,5', 'oops,30', '1,2,3', '31.1,', '120,31&key=123']) {
    assert.equal(K.parseCoordinates(x), null);
  }
  for (const d of ['2025-02-29', K.localDay(1), '2025-14-02']) {
    assert.throws(() => K.collect({ text, shot: d }, local));
  }
  assert.throws(() => K.collect({ text, shot: '2025-01-02', published: '2025-01-01' }, local));
});
test('近七个日历日分开统计分享与实拍，缺失时间不补值，同源只算一次', () => {
  function extra(id, shot, published) {
    return { ...row, id, item: { ...item, id, shot, published } };
  }
  const list = [
    row,
    row,
    extra('old', '2024-01-01', '2024-04-07'),
    extra('unknown', '', '2024-04-06'),
    extra('other', '2024-03-31', '2024-03-31'),
    extra('future', '2024-04-08', '2024-04-08'),
  ];
  const dates = (by) => K.recent(list, 's', by, 7, '2024-04-07').map((r) => r.id);
  assert.deepEqual(dates('shot'), ['s']);
  assert.deepEqual(dates('published'), ['old', 'unknown', 's']);
});
test('撤回多机位原文立即移除原稿且让独立复拍回到审核', () => {
  const follow = { ...row, id: 'f', followup: true, item: { ...item, id: 'x' } };
  const list = K.removeSource([row, { ...row, id: 's2', group: 's2' }, follow], 'u');
  assert.equal(list.length, 1);
  assert.equal(list[0].status, 'review');
  assert.equal(K.nav(list[0]), null);
  assert.equal(K.recent(list, 's', 'shot', 7, '2024-04-07').length, 0);
});
test('时间预算包括现场及离场，缺失路程不视为零', () => {
  assert.equal(K.timeLeft(25, [7, 2, 6, 5]), 5);
  assert.equal(K.timeLeft(25, [17, 3, 6, 5]), -6);
  assert.equal(K.timeLeft(25, [null, 3]), null);
  assert.equal(K.timeLeft(25, []), null);
});
test('步行适配器仅请求已给坐标，按秒向上换算，不伪造耗时', async () => {
  const input = { origin: '120,30', point: good.point };
  const data = (duration) =>
    Response.json({ status: '1', route: { paths: [{ distance: '650', cost: { duration } }] } });
  const out = await walk(input, 'test', async (url) => {
    const u = new URL(url);
    assert.equal(u.pathname, '/v5/direction/walking');
    assert.equal(u.searchParams.get('destination'), good.point);
    assert.equal(u.searchParams.get('show_fields'), 'cost');
    return data('421');
  });
  assert.deepEqual(out, { minutes: 8, meters: 650 });
  await assert.rejects(() => walk(input, 'test', async () => data('')), /路线不可用/);
});
test('视觉模型需要独立同意，输出只取允许的字段和原文片段', async () => {
  let calls = 0;
  const fake = async (url, opts) => {
    calls++;
    assert.equal(new URL(url).hostname, 'unit.cn-beijing.maas.aliyuncs.com');
    assert.ok(!opts.body.includes('private-user'));
    const content = JSON.stringify({
      shots: [{ place: '桥洞', quote: '地点：桥洞', point: '121,30', status: 'ready' }],
    });
    return Response.json({ choices: [{ message: { content } }] });
  };
  const config = { key: 'test', workspace: 'unit' };
  await assert.rejects(() => vision({ text }, config, fake));
  await assert.rejects(() => vision({ text: 'https://xhslink.com/a', permit: true }, config, fake));
  await assert.rejects(() =>
    vision({ text, image: 'https://example.org/1.jpg', permit: true }, config, fake),
  );
  assert.equal(calls, 0);
  const { shots } = await vision({ text, name: 'private-user', permit: true }, config, fake);
  assert.equal(calls, 1);
  assert.equal(shots[0].quote, '地点：桥洞');
  assert.equal(shots[0].point, undefined);
  assert.equal(shots[0].status, undefined);
});
test('MCP 天气适配器验证握手、会话、工具发现、SSE 和释放', async () => {
  const log = [];
  const fake = async (url, opts) => {
    assert.equal(new URL(url).hostname, 'mcp.amap.com');
    if (opts.method === 'DELETE') {
      log.push('delete');
      return new Response(null, { status: 204 });
    }
    let { id, method, params } = JSON.parse(opts.body);
    log.push(method);
    if (method === 'initialize')
      return Response.json(
        { id, result: { protocolVersion: '2025-06-18' } },
        { headers: { 'Mcp-Session-Id': 'test' } },
      );
    assert.equal(opts.headers['Mcp-Session-Id'], 'test');
    if (method === 'notifications/initialized') return new Response(null, { status: 202 });
    if (method === 'tools/list')
      return Response.json({
        id,
        result: {
          tools: [{ name: 'maps_weather', inputSchema: { properties: { city: { type: 'string' } } } }],
        },
      });
    assert.deepEqual(params, { name: 'maps_weather', arguments: { city: '杭州' } });
    const result = {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            forecasts: [
              { city: '杭州市', casts: [{ date: '2024-04-07', dayweather: '晴', daytemp: '20' }] },
            ],
          }),
        },
      ],
    };
    return new Response('data: ' + JSON.stringify({ id, result }) + '\n\n', {
      headers: { 'Content-Type': 'text/event-stream' },
    });
  };
  const output = await weather({ city: '杭州' }, 'test', fake);
  assert.deepEqual(log, ['initialize', 'notifications/initialized', 'tools/list', 'tools/call', 'delete']);
  assert.equal(output.sky, '晴');
});
