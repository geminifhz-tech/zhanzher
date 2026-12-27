import { randomUUID } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withStudy } from './qianyu.mjs';
import { areaService, readCurve, visitorAreas } from './area.mjs';
import { quota, singleFlight, pace } from './quota.mjs';
import { geoQuery } from './spatial.mjs';
import { crowdIn, sampleFor, monthlyProfile, pickProfile } from './public/crowds.mjs';
import { needsChoice, shootingHints, rankViews } from './public/geometry.mjs';

const aoi = { id: 'QTEST001', name: '山水公园', distance: '0', type: '110101' };
const enabled = {
  YUNRUI_SCOPE: 'internal',
  YUNRUI_MCP_URL: 'https://yt-gateway.amap.com/mcp/wendian',
  YUNRUI_API_KEY: randomUUID(),
  YUNRUI_CACHE_HOURS: '48',
  YUNRUI_DAY_CALLS: '4',
  YUNRUI_MONTH_CALLS: '10',
};
const rows = (n = 1) => Array.from({ length: 24 }, (_, hour) => ({ hour, uv: (hour + 1) * n }));
function sandbox(log, broken = false) {
  return async (url, { body, headers, redirect }) => {
    assert.equal(headers.Authorization, 'Bearer ' + enabled.YUNRUI_API_KEY);
    assert.equal(redirect, 'error');
    assert.equal(url, enabled.YUNRUI_MCP_URL);
    const { id, method, params } = JSON.parse(body);
    const result = (obj) => Response.json({ id, result: obj });
    if (method === 'initialize') return result({ protocolVersion: '2025-06-18' });
    if (method === 'notifications/initialized') return new Response(null, { status: 202 });
    if (method === 'tools/list')
      return result({
        tools: [
          {
            name: 'amap_gapi_month_hour_aoi_flow_insight',
            inputSchema: { properties: { aoiId: {}, dayType: {}, ds: {}, hours: {}, profile: {} } },
          },
        ],
      });
    assert.equal(method, 'tools/call');
    log.push(params.arguments);
    const data = rows(params.arguments.dayType === 'weekday' ? 1 : 2);
    if (broken) data.pop();
    const query = Object.fromEntries(data.map(({ hour, uv }) => [hour, { uv }]));
    return result({
      isError: false,
      content: [{ type: 'text', text: JSON.stringify({ code: 0, data: { query } }) }],
    });
  };
}
test('只取包含公共机位的游览范围，不借用几米外的区域或住宅', () => {
  assert.deepEqual(
    visitorAreas([
      null,
      { ...aoi, distance: '3.5' },
      { ...aoi, name: '小区住宅' },
      { ...aoi, type: '120101' },
      aoi,
    ]),
    [{ id: aoi.id, name: aoi.name }],
  );
});
test('高德逆编码只用机位坐标，忽略客户端指定的区域编号、照片及工具地址', async () => {
  const result = await geoQuery(
    { action: 'area', pos: '116,39', aoiId: 'untrusted', photo: 'private', url: 'untrusted' },
    'example',
    async (url) => {
      const parsed = new URL(url);
      assert.equal(parsed.pathname, '/v3/geocode/regeo');
      assert.equal(parsed.searchParams.get('extensions'), 'all');
      assert.doesNotMatch(url, /private|untrusted/);
      return Response.json({
        status: '1',
        regeocode: { aois: [{ ...aoi, distance: '2' }], formatted_address: 'private' },
      });
    },
  );
  assert.deepEqual(result, { status: 'uncovered' });
});
test('未授予权限、主机不符或限额显式关闭时不请求第三方', async () => {
  for (const env of [
    {},
    { ...enabled, YUNRUI_API_KEY: '' },
    { ...enabled, YUNRUI_MCP_URL: 'https://test.amap.com/mcp/wendian' },
    { ...enabled, YUNRUI_SCOPE: '' },
    { ...enabled, YUNRUI_MCP_URL: 'https://other.example.com/' },
    { ...enabled, YUNRUI_DAY_CALLS: '0' },
  ]) {
    let calls = 0;
    const fn = areaService({
      env,
      net: async () => {
        calls++;
      },
      spend: quota(),
    });
    assert.notEqual((await fn([aoi])).status, 'ok');
    assert.equal(calls, 0);
  }
});
test('两类日期各一次批量请求，跨用户合并，按月或到期刷新，严格限额', async () => {
  let t = Date.parse('2026-12-29T08:00:00+08:00');
  const now = () => t;
  const log = [],
    fn = areaService({ env: enabled, now, net: sandbox(log), spend: quota({ now }) });
  const results = await Promise.all([fn([aoi]), fn([aoi]), fn([aoi])]);
  assert.equal(log.length, 2);
  assert.equal(log[0].hours.split(',').length, 24);
  assert.deepEqual(Object.keys(log[0]).sort(), ['aoiId', 'dayType', 'ds', 'hours', 'profile']);
  assert.equal(log[0].ds, '202611');
  const region = monthlyProfile(results[0]);
  assert.equal(crowdIn(region, '2026-12-27', 1380, 1440).index, 100);
  assert.equal(crowdIn(region, '2026-12-28', 1380, 1440).index, 50);
  assert.equal((await fn([aoi])).status, 'ok');
  assert.equal(log.length, 2);
  await fn([{ ...aoi, id: 'QTEST002' }]);
  assert.equal(log.length, 4);
  assert.equal((await fn([{ ...aoi, id: 'QTEST003' }])).status, 'limited');
  t += 49 * 3600000;
  await fn([aoi]);
  assert.equal(log.length, 6);
  t += 18 * 3600000;
  await fn([aoi]);
  assert.equal(log.length, 6); // 1 Jan, December not published.
  t = Date.parse('2027-01-05T23:59:59+08:00');
  await fn([aoi]);
  assert.equal(log[6].ds, '202611');
  t += 1000;
  await fn([aoi]);
  assert.equal(log[8].ds, '202612');
  assert.ok(log.every((p) => p.profile === 'uv'));
  assert.ok(!JSON.stringify(results).includes(enabled.YUNRUI_API_KEY));
  assert.ok(!JSON.stringify(results).includes('QTEST001'));
});
test('没有缓存授权时只合并并发，结束后不复用结果', async () => {
  const log = [],
    fn = areaService({
      env: { ...enabled, YUNRUI_CACHE_HOURS: undefined },
      net: sandbox(log),
      spend: quota(),
    });
  await Promise.all([fn([aoi]), fn([aoi])]);
  await fn([aoi]);
  assert.equal(log.length, 4);
});
test('缺时、错区、空值、重复时段均不编造，失败冷却避免重复花费', async () => {
  const log = [],
    fn = areaService({ env: enabled, net: sandbox(log, true), spend: quota() });
  assert.equal((await fn([aoi])).status, 'unavailable');
  await fn([aoi]);
  assert.equal(log.length, 1);
  const query = Object.fromEntries(
    rows()
      .reverse()
      .map(({ hour, uv }) => [hour, { uv }]),
  );
  const valid = { code: 0, data: { query } };
  const request = { aoiId: 'right', dayType: 'weekday', ds: '202611' };
  assert.deepEqual(
    readCurve(valid, request),
    rows().map((r) => r.uv),
  );
  const { 0: first, ...rest } = query;
  for (const arg of [
    { ...valid, code: 2 },
    { ...valid, aoiId: 'other' },
    { ...valid, ds: '202610' },
    { ...valid, data: { query: { ...query, 0: { ...first, dayType: 'weekend' } } } },
    { ...valid, data: { query: { ...rest, '00': first } } },
    { ...valid, data: { query: rest } },
    ...[null, '', false, NaN, -1, '5'].map((uv) => ({ ...valid, data: { query: { ...rest, 0: { uv } } } })),
  ])
    assert.throws(() => readCurve(arg, request));
  assert.equal(sampleFor([121.49039, 31.238992], Date.parse('2027-03-01')), null);
});
test('配额按北京时间跨日跨月，重启保留，文件只记录计数', () => {
  const directory = mkdtempSync(join(tmpdir(), 'spotkit-usage-'));
  let time = Date.parse('2026-12-30T23:59:59+08:00');
  try {
    const make = () => quota({ directory, now: () => time });
    assert.equal(make()('search', 2, 2, 3), true);
    assert.equal(make()('search', 1, 2, 3), false);
    time += 2000;
    assert.equal(make()('search', 2, 2, 3), false);
    assert.equal(make()('search', 1, 2, 3), true);
    assert.deepEqual(JSON.parse(readFileSync(join(directory, 'geo-quota.json'))), {
      search: { date: '2026-12-31', used: 1, total: 3 },
    });
    time += 86400000;
    assert.equal(make()('search', 2, 2, 3), true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
test('异常请求立即释放合并标识', async () => {
  const fn = singleFlight();
  await assert.rejects(
    fn('p', () => {
      throw Error('query');
    }),
  );
  assert.equal(await fn('p', () => 1), 1);
});
test('不能把长城、附属设施或同名异地的搜索首项当成确定答案', () => {
  const landmark = (name, city = '北京市') => ({ name, city });
  assert.equal(needsChoice('长城', '', [landmark('八达岭长城')]), true);
  assert.equal(needsChoice('长城', '北京', [landmark('长城')]), true);
  assert.equal(needsChoice('天坛祈年殿', '北京', [landmark('天坛公园-祈年殿')]), false);
  assert.equal(needsChoice('祈年殿', '北京', [landmark('祈年殿西配殿')]), true);
  assert.equal(needsChoice('广州塔', '广州', [landmark('广州塔', '广州市')]), false);
  assert.equal(needsChoice('广州塔', '广州', [landmark('广州塔')]), true);
  assert.equal(needsChoice('名胜', '北京', [landmark('名胜'), landmark('名胜')]), true);
});
test('单地标可利用同城明确标注的打卡点，不提升为双地标证据', () => {
  const a = { id: 'a', name: '古塔', pos: [120, 30], x: 50, city: '杭州市' };
  const p = { ...a, id: 'b', name: '古塔合影(打卡点)', pos: [120, 30.0004] };
  const other = { id: 'c', name: '公园观景台', pos: [120.005, 30] };
  const hints = shootingHints(a, [a, p, other, { ...p, city: '宁波市' }]);
  assert.deepEqual(hints, [p]);
  const [top] = rankViews([a], [other, ...hints], '公园');
  assert.equal(top.id, p.id);
  assert.equal(top.fit, 'single');
});

test('不把明确暂停开放的观景台列为机位，单地标采用两个查询兼顾近处和视野', async () => {
  const subject = { pos: [120, 30], id: 's', x: 50, name: '古塔' };
  const points = [
    { name: '鸟巢北广场', pos: [120, 30.003] },
    { name: '大楼观景台(暂停开放)', pos: [120, 30.002] },
    { name: '不对外开放的公园', pos: [120, 30.001] },
    { name: '无关公园', pos: [120, 30.025] },
  ];
  assert.deepEqual(
    rankViews([subject], points, '城市').map((p) => p.name),
    ['鸟巢北广场'],
  );
  const requests = [];
  await geoQuery({ action: 'nearby', pos: '120,30', single: true, scene: '城市' }, 'dummy', async (url) => {
    requests.push(new URL(url).searchParams);
    return Response.json({ status: '1', pois: [] });
  });
  assert.equal(requests.length, 2);
  assert.equal(requests[0].get('sortrule'), 'distance');
  assert.equal(requests[0].get('radius'), '1350');
});

test('一次双地标查询可以连续发出，短时间内的第二次会被错开，不无限排队', () => {
  let t = 10000;
  const delay = pace({ now: () => t });
  assert.deepEqual([delay(1), delay(1), delay(2)], [0, 0, 0]);
  assert.equal(delay(2), 1100);
  assert.equal(delay(2), 1100);
  assert.equal(delay(4), 2200);
  assert.equal(delay(1), -1);
  t += 3500;
  assert.equal(delay(2), 0);
});

test('参赛模式仅用服务商额度，查询结果优先于模拟曲线', async () => {
  const log = [],
    pos = [121.49039, 31.238992],
    now = () => Date.parse('2026-12-27T10:00:00+08:00');
  const fn = areaService({
    env: { ...enabled, YUNRUI_DAY_CALLS: '', YUNRUI_MONTH_CALLS: undefined },
    now,
    net: sandbox(log),
    spend: quota({ now }),
  });
  const data = await fn([aoi]);
  assert.equal(log.length, 2);
  assert.equal(pickProfile(data, pos, now()).provider, 'yunrui');
  assert.equal(pickProfile({ ...data, work: [] }, pos, now()).id, 'bund');
  assert.equal(pickProfile({ ...data, provider: null }, [113.324553, 23.106414], now()), null);
  assert.equal(pickProfile({ ...data, month: '202613' }, [113.324553, 23.106414], now()), null);
});

test('网关积分不足时丢弃不完整结果，短暂暂停全账户查询，稍后自动恢复', async () => {
  let t = Date.parse('2026-12-26T14:00:00+08:00'),
    rejected = true,
    count = 0;
  const now = () => t,
    healthy = sandbox([]);
  const net = async (url, opts) => {
    count++;
    const body = JSON.parse(opts.body);
    if (rejected && body.params?.arguments?.dayType === 'weekend')
      return Response.json({
        id: body.id,
        error: { code: -32003, message: '积分余额不足', detail: 'do-not-leak' },
      });
    return healthy(url, opts);
  };
  const query = areaService({ env: { ...enabled, YUNRUI_DAY_CALLS: '' }, now, net, spend: quota({ now }) });
  assert.deepEqual(await query([aoi]), { name: aoi.name, status: 'credits' });
  assert.equal(count, 5);
  rejected = false;
  assert.equal((await query([{ ...aoi, id: 'QTEST007' }])).status, 'credits');
  assert.equal(count, 5);
  t += 30001;
  assert.equal((await query([aoi])).status, 'ok');
  assert.equal(count, 10);
});

test('独立的景区历史样本有来源校验，不能使云睿直连验收通过', () => {
  const point = [113.324521, 23.106428],
    now = Date.parse('2026-12-27T13:00:00+08:00');
  const row = Array.from({ length: 24 }, (_, k) => (k === 12 ? 100 : 52));
  const record = {
    status: 'study',
    reason: 'credits',
    provider: 'qianyu',
    name: '测试公园',
    month: '202611',
    grids: 7,
    dayGroups: 'workHoliday',
    work: row,
    rest: row,
  };
  assert.equal(monthlyProfile(record), null);
  assert.equal(pickProfile(record, point, now).provider, 'qianyu');
  assert.equal(pickProfile({ ...record, work: row.slice(1) }, point, now), null);
  assert.equal(pickProfile({ ...record, dayGroups: 'unknown' }, point, now), null);
  assert.equal(pickProfile({ ...record, provider: 'yunrui' }, point, now), null);
  assert.equal(pickProfile({ ...record, status: 'ok' }, point, now), null);
  const area = { name: '广州塔', id: 'TEST-AOI' },
    denied = { name: area.name, status: 'credits' };
  const live = { name: area.name, status: 'ok', provider: 'yunrui' };
  assert.equal(withStudy(live, area, now, 'internal'), live);
  assert.equal(withStudy(denied, area, now, 'public'), denied);
  assert.equal(withStudy(denied, { ...area, id: 'NO-MATCH' }, now, 'internal'), denied);
  assert.equal(withStudy(denied, { ...area, name: '广州塔广场' }, now, 'internal'), denied);
  assert.equal(withStudy(denied, area, Date.parse('2028-01-01'), 'internal'), denied);
});

test('自备聚合曲线按区域、时效和身份隔离，云睿可用时优先用查询结果', () => {
  const now = Date.parse('2026-12-27T13:00:00+08:00');
  const name = '示例公园',
    area = { id: 'park-a', name };
  const denied = { name, status: 'credits' },
    live = { name, status: 'ok', provider: 'yunrui' };
  const work = Array.from({ length: 24 }, (_, h) => (h === 10 ? 100 : h));
  const rest = work.slice().reverse();
  const table = new Map([
    [
      area.id,
      {
        name,
        from: now - 1,
        until: now + 1,
        month: '202611',
        dayGroups: 'workHoliday',
        grids: 2,
        work,
        rest,
      },
    ],
  ]);
  const read = (data, at = now, scope = 'internal', place = area) =>
    withStudy(data, place, at, scope, table);
  assert.equal(read(live), live);
  assert.equal(read(denied, now, 'public'), denied);
  assert.equal(read(denied, now + 1), denied);
  assert.equal(read(denied, now - 2), denied);
  assert.equal(read(denied, now, 'internal', { ...area, id: 'other' }), denied);
  const summary = read(denied);
  assert.equal(summary.status, 'study');
  assert.equal(summary.reason, 'credits');
  assert.equal(monthlyProfile(summary), null);
  assert.ok(!JSON.stringify(summary).includes(area.id));
  const profile = pickProfile(summary, null, now);
  assert.equal(crowdIn(profile, '2026-12-28', 600, 630).index, 100);
  assert.equal(crowdIn(profile, '2026-12-27', 600, 630).index, 13);
  assert.match(crowdIn(profile, '2026-12-27', 600, 630).label, /千舆.*节假日近似/);
  table.get(area.id).rest = rest.slice(0, 2);
  assert.equal(read(denied), denied);
});
