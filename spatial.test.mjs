import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeClues, geoQuery, placeInfo, recognize } from './spatial.mjs';
import {
  signed,
  heading,
  bearing,
  project,
  rankViews,
  inferView,
  clusters,
  fitPoints,
  referenceBox,
} from './public/geometry.mjs';
import { meters, offset } from './public/markers.mjs';
const origin = [121.49, 31.24];
const A = { id: 'a', x: 25, name: '甲', pos: project(origin, 345, 1170) };
const B = { id: 'b', x: 75, name: '乙', pos: project(origin, 15, 980) };
const point = (name, pos = origin) => ({ name, pos, id: name });
const send = (body) => ({ ok: true, json: async () => ({ status: '1', ...body }) });
test('两地标跨正北的夹角取短弧，透视符合视场模型', () => {
  assert.equal(signed(350), -10);
  assert.equal(heading(359), '北');
  assert.equal(heading(-90), '西');
  const v = inferView(origin, [B, A]);
  assert.equal(v.fit, 'pair');
  assert.ok(Math.abs(signed(v.yaw)) < 0.15);
  assert.ok(Math.abs(v.gap - 30) < 0.2);
  assert.ok(Math.abs(v.fov - 57) <= 2);
  assert.ok(Math.abs(bearing(origin, B.pos) - 15) < 0.1);
});
test('左右颠倒排除，同位置或单地标只给参考方向', () => {
  const p = point('滨江公园');
  assert.deepEqual(
    rankViews(
      [
        { ...A, x: 75 },
        { ...B, x: 25 },
      ],
      [p],
      '滨水',
    ),
    [],
  );
  assert.equal(inferView(origin, [A]).fit, 'single');
  assert.equal(inferView(origin, [A, { ...B, x: 26 }]).fit, 'single');
  assert.equal(inferView(origin, [A, { ...A, x: 64 }]).fit, 'single');
  assert.deepEqual(rankViews([], [p], '城市'), []);
});
test('过滤地下、室内、同址及重复机位，保留公开观景点', () => {
  const list = [
    point('某观光隧道'),
    point('滨江观景平台'),
    point('某观景厅酒店'),
    point('步道', project(origin, 1, 38)),
    A,
    B,
  ];
  const output = rankViews([A, B], list, '滨水');
  assert.equal(output.length, 1);
  assert.equal(output[0].name, '滨江观景平台');
  assert.ok(Math.abs(output[0].distance - 1170) < 5);
});
test('街区半径与去重距离分别为400米、45米', () => {
  const list = [
    point('滨江公园'),
    point('河边', project(origin, 170, 35)),
    point('纪念馆', project(origin, 120, 180)),
    point('北公园', project(origin, 30, 660)),
    point('停车场'),
  ];
  const result = clusters(list);
  assert.deepEqual(
    result.map((x) => x.sites.length),
    [2, 1],
  );
  assert.equal(result[0].name, '滨江公园');
});
test('地图适配窄屏，叠图按参考照片比例居中取景', () => {
  const fit = fitPoints([origin, A.pos, B.pos], 320, 370);
  for (const p of [origin, A.pos, B.pos]) {
    const [x, y] = offset(p, fit.center, fit.zoom);
    assert.ok(Math.abs(x) < 150 && Math.abs(y) < 165);
  }
  assert.deepEqual(referenceBox(390, 844, 600, 400), { x: 0, y: 292, w: 390, h: 260 });
  assert.deepEqual(referenceBox(500, 400, 300, 600), { x: 150, y: 0, w: 200, h: 400 });
});
test('视觉结果过滤无效地标、越界坐标和危险建议', () => {
  const clues = normalizeClues({
    scene: '火星',
    city: '<上海>',
    landmarks: [
      { name: '东方明珠', x: -70 },
      { name: '住宅', x: 70 },
    ],
    tip: '后退三步',
    height: 888,
  });
  assert.deepEqual(clues.landmarks, [{ name: '东方明珠', x: 1 }]);
  assert.equal(clues.scene, '城市');
  assert.doesNotMatch(clues.tip, /后退/);
  assert.equal(clues.city, '上海');
  assert.equal(clues.height, 99);
});
test('未授权识图在网络前被拦截', async () => {
  let calls = 0;
  await assert.rejects(recognize({ consent: false }, null, () => calls++));
  assert.equal(calls, 0);
});
test('城市与导航入口字段透传，图片不发往高德，缺失入口保留为空', async () => {
  const site = {
    name: '东方明珠',
    location: '121.5,31.2',
    typecode: '110101',
    navi: { entr_location: '121.501,31.204' },
  };
  const { pois } = await geoQuery(
    { action: 'place', keyword: site.name, city: '上海', photo: 'private' },
    'example',
    async (url) => {
      const params = new URL(url).searchParams;
      assert.equal(params.get('city_limit'), 'true');
      assert.equal(params.get('region'), '上海');
      assert.ok(!params.has('photo'));
      assert.ok(params.get('show_fields').includes('navi'));
      return send({ pois: [site] });
    },
  );
  assert.deepEqual(pois[0].entry, [121.501, 31.204]);
  assert.ok(meters(pois[0].entry, pois[0].pos) > 1);
  assert.equal(placeInfo({ ...site, navi: {} }).entry, null);
  assert.equal(placeInfo({ ...site, location: '400,300' }), null);
});
test('周边检索部分失败仍可返回有效的公共类别，拒绝异常坐标', async () => {
  const a = await geoQuery({ action: 'nearby', pos: '121,31' }, 'example', async (url) => {
    if (new URL(url).searchParams.has('keywords')) throw Error();
    return send({
      pois: [
        { name: '公园', location: '121,31', typecode: '110101' },
        { name: '民宿', location: '121.1,31', typecode: '100000' },
      ],
    });
  });
  assert.equal(a.partial, true);
  assert.equal(a.pois.length, 1);
  await assert.rejects(geoQuery({ action: 'district', pos: 'not coordinates' }, 'example'));
});
test('步行使用高德路径，仅向请求几何的调用方返回有效路径点', async () => {
  const req = { action: 'walk', origin: '121,31', point: '121.001,31' };
  const fn = async () =>
    send({
      route: {
        paths: [
          { distance: '100', cost: { duration: '63' }, steps: [{ polyline: '121,31;invalid;121.001,31' }] },
        ],
      },
    });
  assert.deepEqual(await geoQuery(req, 'example', fn), { minutes: 2, meters: 100 });
  assert.deepEqual((await geoQuery({ ...req, geometry: true }, 'example', fn)).path, [
    [121, 31],
    [121.001, 31],
  ]);
});

test('按名称选择景点时保留它的精确坐标，避免附近更密集的街区替换客流取样位置', () => {
  const selected = point('山水公园', project(origin, 180, 760));
  const list = [
    point('碑林'),
    point('红楼', project(origin, 20, 110)),
    point('画廊', project(origin, 90, 128)),
  ];
  const [focus, nearby] = clusters(list, 3, selected);
  assert.equal(focus.focused, true);
  assert.equal(focus.sites[0], selected);
  assert.equal(focus.pos, selected.pos);
  assert.equal(nearby.sites.length, 3);
  assert.equal(clusters([...list, selected], 3, selected)[0].sites.length, 1);
  assert.equal(clusters(list, 3, { ...selected, hours: '暂停开放' })[0].focused, undefined);
});
