import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chinaDates,
  solarEvents,
  photoDay,
  planDays,
  sunAt,
  inLight,
  lights,
  opening,
} from './public/light.mjs';
import { normalizeClues, geoQuery } from './spatial.mjs';
const day = '2026-12-27',
  point = { pos: [121.49, 31.239], yaw: 113, fov: 54 };
const now = Date.parse(day + 'T04:00:00+08:00');
const forecast = { days: chinaDates(now).map((date) => ({ date, day: '晴', night: '晴' })) };
const sample = { point, now, date: day, kind: '日间', forecast };
test('北京时间跨日正确，上海冬至附近的日出日落经外部时间表核对', () => {
  assert.equal(chinaDates(Date.parse('2026-12-26T16:01Z'))[0], day);
  const t = solarEvents(point.pos, day);
  assert.ok(Math.abs(t.rise - 411) <= 3 && Math.abs(t.set - 1018) <= 3);
  assert.ok(Math.abs(t.riseAz - 117) <= 2 && Math.abs(t.setAz - 243) <= 2);
});
test('夜间即使空无一人，白天照片依然只能安排在太阳高度足够的白天', () => {
  const crowdAt = (p, d, t) => ({ level: t > 1000 || t < 460 ? 0 : 9 });
  const { best } = photoDay({ ...sample, crowdAt });
  assert.ok(best && best.crowd.level === 9);
  assert.ok(
    sunAt(point.pos, day, best.start).altitude >= 14 && sunAt(point.pos, day, best.end).altitude >= 14,
  );
});
test('允许客流影响同等光线内的时刻，同时保留仅看光线选项', () => {
  const crowdAt = (p, d, t) => ({ level: t >= 780 ? 3 : 1 });
  const a = photoDay({ ...sample, crowdAt }),
    b = photoDay({ ...sample, crowdAt, avoid: false });
  assert.ok(a.best.start < 780 && b.best.start >= 780);
  assert.equal(a.best.tier, b.best.tier);
});
test('日落和日出有硬约束，镜头朝东南要求太阳入镜时只保留晨光', () => {
  const a = photoDay({ ...sample, kind: '金色低阳', sunInFrame: true });
  assert.ok(a.best?.mid.am);
  assert.match(photoDay({ ...sample, kind: '日落', sunInFrame: true }).reason, /镜头朝向/);
  assert.ok(photoDay({ ...sample, kind: '日落' }).best.mid.am === false);
  assert.equal(photoDay({ ...sample, kind: '待确认' }).best, undefined);
});
test('今天来不及出发就换一天，保留晨光，并按路线提前到场', () => {
  const a = planDays({ ...sample, kind: '日出', walk: 19, now: Date.parse(day + 'T06:55:00+08:00') });
  assert.ok(!a.days[0].best);
  assert.equal(a.first.date, '2026-12-28');
  assert.equal(a.first.best.start - a.first.best.leave, 29);
});
test('阴雨不推荐低阳，未知天气不虚构晴天，缺少光线则不猜时间', () => {
  const cloudy = { days: [{ date: day, day: '阴', night: '晴' }] };
  assert.equal(photoDay({ ...sample, kind: '日落', forecast: cloudy }).best, undefined);
  assert.ok(photoDay({ ...sample, kind: '阴天柔光', forecast: cloudy }).best);
  assert.equal(photoDay({ ...sample, forecast: null }).best.grade, 1);
  assert.equal(normalizeClues({ light: '随便' }).light, '待确认');
});
test('分段开放时间、闭园状态、预留时间限制均被遵守', () => {
  assert.deepEqual(opening('06:00-11:00 13:30-17:00'), [
    [360, 660],
    [810, 1020],
  ]);
  assert.deepEqual(opening('今日闭园'), []);
  const a = photoDay({ ...sample, point: { ...point, hours: '09:00-16:00' }, kind: '日出' });
  assert.match(a.reason, /开放时段/);
});
test('各季节不同地点的推荐窗口从头到尾均符合原图光线', () => {
  for (const date of [day, '2027-06-21', '2027-03-21'])
    for (const pos of [
      [121.5, 31.2],
      [87.6, 43.8],
      [113.3, 23.1],
    ]) {
      for (const kind of lights) {
        const a = photoDay({ date, point: { pos }, now: Date.parse(date + 'T00:00:00+08:00'), kind });
        if (a.best)
          for (let t = a.best.start; t <= a.best.end; t++) assert.ok(inLight(kind, sunAt(pos, date, t)));
      }
    }
});
test('高德天气接口只接受行政区编码并筛选预报字段', async () => {
  const request = { action: 'forecast', adcode: '310101' };
  const res = await geoQuery(request, 'dummy', async (url) => {
    assert.equal(new URL(url).searchParams.get('city'), '310101');
    return {
      ok: true,
      json: async () => ({
        status: '1',
        forecasts: [
          {
            city: '黄浦区',
            casts: [{ date: day, dayweather: '晴', nightweather: '多云', extra: 'irrelevant' }],
          },
        ],
      }),
    };
  });
  assert.deepEqual(res.days, [{ date: day, day: '晴', night: '多云' }]);
  await assert.rejects(geoQuery({ ...request, adcode: 'invalid' }, 'dummy'));
});

import { crowdAt, regionFor, regions } from './public/crowds.mjs';
test('四个街区使用两套完整的 24 小时模拟曲线，不向样本外推', () => {
  assert.equal(regions.length, 4);
  for (const r of regions) {
    for (const values of [r.work, r.rest]) {
      assert.equal(values.length, 24);
      assert.ok(values.every((x) => Number.isInteger(x) && x >= 0 && x <= 100));
    }
    assert.equal(regionFor(r.pos), r);
  }
  assert.equal(crowdAt([116.4, 39.9], day, 800, 810), null);
  assert.equal(regionFor([121.490926, 31.240821]).id, 'bund');
  assert.equal(regionFor([121.489143, 31.24235]).id, 'yuan');
  assert.deepEqual(
    regions.map((r) => crowdAt(r.pos, day, 1080, 1100).index),
    [92, 54, 77, 63],
  );
  assert.deepEqual(
    regions.map((r) => crowdAt(r.pos, '2026-12-28', 1080, 1100).index),
    [71, 40, 75, 53],
  );
  assert.equal(crowdAt(regions[0].pos, day, 1075, 1085).index, 100);
});
test('用模拟样本在同光线里避峰，明确的日落不改成清晨', () => {
  const opts = { ...sample, now: Date.parse(day + 'T11:30:00+08:00'), crowdAt };
  const a = photoDay(opts),
    b = photoDay({ ...opts, avoid: false });
  assert.ok(a.best.crowd.index < b.best.crowd.index);
  assert.equal(a.best.tier, b.best.tier);
  const sunset = planDays({ ...opts, kind: '日落' });
  assert.ok(sunset.days.every((d) => d.best && !d.best.mid.am));
  assert.ok(sunset.first.best.crowd.index < sunset.days[0].best.crowd.index);
});

test('同日客流指数 50 到 49 不值得改时间，降低 5 点且光线合适才换', () => {
  const fixed = photoDay(sample).best;
  const result = (index) =>
    photoDay({ ...sample, crowdAt: (_, d, t) => ({ index: t === fixed.start ? 50 : index }) });
  for (const n of [49, 46, 50]) assert.equal(result(n).best.start, fixed.start);
  const moved = result(45).best;
  assert.notEqual(moved.start, fixed.start);
  assert.equal(moved.tier, fixed.tier);
  assert.equal(moved.crowd.index, 45);
});
test('跨天也按真实差值比较，不能因客流缺测或只差一点而改日期', () => {
  const plan = (index) =>
    planDays({
      ...sample,
      crowdAt: (_, d) => (d === day ? { index: 50 } : index === null ? null : { index }),
    });
  assert.equal(plan(null).first.date, day);
  assert.equal(plan(49).first.date, day);
  assert.equal(plan(45).first.date, '2026-12-28');
});
