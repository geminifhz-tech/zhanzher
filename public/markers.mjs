export const places = [
  {
    id: 'river',
    title: '江畔同框',
    area: '北外滩滨江',
    photo: 'hero',
    sample: 'camera',
    gallery: ['look', 'smile', 'night'],
    people: 18,
    pos: [121.5019, 31.24763],
    walk: 4,
    meters: 260,
    type: ['人像', '日落'],
    camera: '站在长椅旁，朝对岸取景',
    person: '站在栏杆内侧，侧身看向江面',
    align: '把东方明珠留在人物左边',
    tip: '侧身看向江面，放松肩膀',
    anchor: '北外滩滨江',
    target: [0.68, 0.395, 0.46],
    angle: 51,
  },
  {
    id: 'lane',
    title: '梧桐光影',
    area: '北外滩街区',
    photo: 'trees',
    gallery: ['trees'],
    people: 12,
    pos: [121.49645, 31.25266],
    walk: 9,
    meters: 630,
    type: ['人像', '街景'],
    camera: '站在步道中央，取景沿树列延伸',
    person: '站在人行道的斑驳光影里',
    align: '树冠居中，留出脚下的路面',
    tip: '转身看向树梢，手自然垂下',
    anchor: '北外滩街区',
    target: [0.52, 0.44, 0.43],
    angle: 120,
  },
  {
    id: 'tower',
    title: '钟楼转角',
    area: '北外滩街区',
    photo: 'tower',
    gallery: ['tower'],
    people: 9,
    pos: [121.50255, 31.25405],
    walk: 11,
    meters: 790,
    type: ['街景', '建筑'],
    camera: '在步行区低角度取景，保留钟面',
    person: '站在砖墙边，面向有光的一侧',
    align: '让楼角和画面边缘保持平行',
    tip: '轻抬下巴，看向钟楼',
    anchor: '北外滩街区',
    target: [0.36, 0.54, 0.4],
    angle: 62,
  },
  {
    id: 'bridge',
    title: '金色桥影',
    area: '北外滩滨江',
    photo: 'bridge',
    gallery: ['bridge'],
    people: 15,
    pos: [121.50726, 31.25172],
    walk: 14,
    meters: 970,
    type: ['日落', '建筑'],
    camera: '取景时保留完整桥拱和水面',
    person: '站在步道护栏内侧',
    align: '把水面放在下三分线附近',
    tip: '侧身望向桥面，双臂自然垂下',
    anchor: '北外滩滨江',
    target: [0.72, 0.5, 0.34],
    angle: 39,
  },
];
export const photos = {
  hero: ['hero', 0, 0],
  camera: ['camera', 0, 0],
  trees: ['atlas', 0, 0],
  tower: ['atlas', 1, 0],
  bridge: ['atlas', 2, 0],
  look: ['atlas', 0, 1],
  smile: ['atlas', 1, 1],
  night: ['atlas', 2, 1],
};
export const labels = {
  look: '微风 · 回眸',
  smile: '小橘 · 夕阳近景',
  night: '云朵 · 蓝调时刻',
  trees: '小满 · 林荫道',
  tower: '清雨 · 钟楼',
  bridge: '阿江 · 晚霞',
  hero: '江畔同框',
  camera: '临江侧身',
};
export const galleryGuides = {
  look: { align: '人物靠右，左边留出东方明珠', tip: '身体朝向江面，回头看镜头' },
  smile: { align: '拉近镜头，把夕阳留在右侧', tip: '微微抬头，转向镜头笑一笑' },
  night: { align: '人物靠左，右边留出城市天际线', tip: '侧身望向右边，手轻搭在栏杆上' },
};
export const sampleOrigin = [121.4992, 31.24685];
export const destinationZoom = 15;
export function world([lon, lat], z) {
  const size = 256 * 2 ** z;
  return [
    ((lon + 180) / 360) * size,
    ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * size,
  ];
}
export function lnglat([x, y], z) {
  const size = 256 * 2 ** z;
  return [(x / size) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / size))) * 180) / Math.PI];
}
export function offset(p, center, z) {
  const a = world(p, z),
    b = world(center, z);
  return [a[0] - b[0], a[1] - b[1]];
}
export function meters(a, b) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b[1] - a[1]) * rad) / 2) ** 2 +
    Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(((b[0] - a[0]) * rad) / 2) ** 2;
  return Math.round(12742000 * Math.asin(Math.min(1, Math.sqrt(h))));
}
export function toAmap(place, walk = false) {
  const name = place.area + '（机位示意）';
  const url = new URL(walk ? 'https://uri.amap.com/navigation' : 'https://uri.amap.com/marker');
  // On mobile AMap can request the origin directly. No GPS data goes in the link.
  if (walk) {
    url.searchParams.set('to', [...place.pos, name].join(','));
    url.searchParams.set('mode', 'walk');
  } else {
    url.searchParams.set('position', place.pos.join(','));
    url.searchParams.set('name', name);
  }
  url.searchParams.set('src', 'zhanzher');
  url.searchParams.set('callnative', '1');
  return url.href;
}
