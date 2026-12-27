import { createServer as http } from 'node:http';
import { createServer as https } from 'node:https';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';
import { extname } from 'node:path';
import { phoneSetup, phonePage, cloudPhonePage, hostedAccess, phonePass } from './access.mjs';
import { InvalidBody, jsonData } from './request-body.mjs';
import { coach, probeModel, provider } from './coach.mjs';
import { liveEnabled, negotiate } from './realtime.mjs';
import { singleFlight, reserve, pace } from './quota.mjs';
import { recognize, geoQuery } from './spatial.mjs';
import { walk, weather, vision } from './providers.mjs';
import * as icons from 'lucide';
process.chdir(fileURLToPath(new URL('.', import.meta.url)));
if (!process.env.PUBLIC_ORIGIN && existsSync('.env.local')) process.loadEnvFile('.env.local');
const port = Number(process.env.PORT || 4173);
const hosted = !!process.env.PUBLIC_ORIGIN;
const relay = !hosted && process.env.SPOT_CLOUD_MAP === '1';
const canSearch = !!process.env.AMAP_WEB_KEY || relay;
const inflight = singleFlight(),
  searchDelay = pace();
const caps = {
  search: [Number(process.env.SPOT_SEARCH_DAILY ?? 145), Number(process.env.SPOT_SEARCH_MONTHLY ?? 4500)],
  weather: [
    Number(process.env.SPOT_WEATHER_DAILY ?? 145),
    Number(process.env.SPOT_WEATHER_MONTHLY ?? 4500),
  ],
  base: [Number(process.env.SPOT_BASE_DAILY ?? 500), Number(process.env.SPOT_BASE_MONTHLY ?? 15000)],
};
const mapLimit = new Map();
function spend(req, units) {
  const k = req.socket.remoteAddress,
    t = Date.now();
  let info = mapLimit.get(k);
  if (!info || t > info.until) {
    if (mapLimit.size > 500) mapLimit.clear();
    mapLimit.set(k, (info = { left: 45, until: t + 60000 }));
  }
  info.left -= units;
  return info.left >= 0;
}
const origin = process.env.PUBLIC_ORIGIN || 'http://127.0.0.1:' + port;
const hostValue = new URL(origin).host;
const attempts = new Map();
function limited(req, failed = false) {
  const now = Date.now(),
    id = req.socket.remoteAddress;
  const item = attempts.get(id);
  if (item && now < item.until) {
    if (failed) item.count++;
    return item.count >= 18;
  }
  if (!failed) return false;
  if (attempts.size >= 4096) {
    for (const [k, e] of attempts) if (e.until <= now) attempts.delete(k);
    if (attempts.size >= 4096) return true;
  }
  attempts.set(id, { until: now + 60000, count: 1 });
  return false;
}
let lan = hosted ? hostedAccess(origin, process.env.PREVIEW_CODE, process.env.SPOT_ACCESS_CODE) : null;
let engaged = 0,
  remaining = 0,
  day = '';
let rtcDay = '',
  rtcCalls = 0;
const capacity = hosted && ['ark', 'deepseek'].includes(provider()) ? 3 : 1;
const iconNames =
  'ArrowLeft ArrowRight ArrowUpLeft ArrowUpRight MapPin PersonStanding Footprints Layers ChevronDown ChevronUp ChevronRight Sparkles Camera ScanLine SwitchCamera RefreshCcw Images Image Navigation LocateFixed Heart X Check Copy ZoomIn Route Compass Download Share Grid3x3 Sun Timer Aperture SlidersHorizontal Info Map ImagePlus CircleHelp Pause Maximize2 RotateCcw Crosshair Lock KeyRound Smartphone QrCode Plus Minus SunMedium CloudSun MoveRight WandSparkles CameraOff Scan Eye EyeOff LayoutGrid ChevronLeft GalleryHorizontalEnd House Star LoaderCircle User RoundCorner ScanEye Send BatteryFull Share2 Maximize Minimize Focus ScanFace'.split(
    ' ',
  );
const iconSet = Object.fromEntries(
  [
    ...iconNames,
    'Volume2',
    'VolumeX',
    'Building2',
    'ScanSearch',
    'Box',
    'Mountain',
    'Trees',
    'Waves',
    'MapPinned',
    'ImageUp',
    'ArrowUpRight',
    'Pencil',
    'Locate',
    'Landmark',
    'Waypoints',
    'ChevronsUp',
    'MapPinCheck',
    'CircleHelp',
    'FolderOpen',
    'Clock3',
    'ExternalLink',
    'Images',
  ]
    .filter((n) => icons[n])
    .map((n) => [n, icons[n]]),
);
const glyphs = 'export const icons=' + JSON.stringify(iconSet);
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.task': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
};
const jsConfig = () => Boolean(process.env.AMAP_JS_KEY && process.env.AMAP_SECURITY_CODE);
const entryImages = [
  '/photos/daybreak.webp',
  '/photos/daybreak-portrait.webp',
  '/photos/meili.webp',
  '/photos/meili-portrait.webp',
  '/photos/westlake.webp',
  '/photos/westlake-portrait.webp',
  '/photos/hero.jpg',
  '/photos/camera.jpg',
];
const entryAssets = new Set([
  '/spot.svg',
  '/pair.mjs',
  '/entry.css',
  '/manifest.webmanifest',
  ...entryImages,
]);
function permittedPath(path) {
  if (path === '/') return 'index.html';
  if (path === '/index.html' || path === '/map') return 'index.html';
  if (/^\/(vision_bundle\.mjs|wasm\/vision_wasm_(module_)?internal\.(js|wasm))$/.test(path))
    return 'node_modules/@mediapipe/tasks-vision' + path;
  if (
    /^\/(?:(?:photos|models)\/)?[A-Za-z0-9_-]+\.(?:css|mjs|jpg|webp|task|svg|png|webmanifest)$/.test(path)
  )
    return 'public' + path;
}
async function amapProxy(url, res) {
  const rest = url.pathname.substring('/_AMapService'.length);
  if (
    !jsConfig() ||
    !/^\/(v[345]\/|restapi\/|traffic\/|maps\/)[a-zA-Z0-9_./-]+$/.test(rest) ||
    rest.includes('..')
  )
    throw Error();
  const api = rest.startsWith('/v4/map/styles')
    ? 'webapi.amap.com'
    : rest.startsWith('/v3/vectormap')
      ? 'fmap01.amap.com'
      : 'restapi.amap.com';
  url.searchParams.set('jscode', process.env.AMAP_SECURITY_CODE);
  const r = await fetch('https://' + api + rest + '?' + url.searchParams.toString(), {
    redirect: 'error',
    signal: AbortSignal.timeout(9000),
  });
  const body = Buffer.from(await r.arrayBuffer());
  res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') || 'application/octet-stream' });
  res.end(body);
}
function handler(base, local) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(self), microphone=' + (liveEnabled() ? '(self)' : '()') + ', geolocation=(self)',
    );
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; base-uri 'none'; object-src 'none'; form-action 'self'; frame-ancestors 'none'; frame-src https://www.amap.com https://amap.com; img-src 'self' data: blob: https://*.amap.com https://*.autonavi.com https://*.a-map.cn; style-src 'self' 'unsafe-inline' https://*.amap.com; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval' blob: https://*.amap.com https://*.autonavi.com; worker-src 'self' blob:; media-src 'self' blob:; connect-src 'self' blob: https://*.amap.com https://*.autonavi.com https://*.a-map.cn",
    );
    const send = (n, type, body) => {
      if (!res.destroyed) {
        res.writeHead(n, { 'Content-Type': type });
        res.end(body);
      }
    };
    const json = (n, o) => send(n, 'application/json; charset=utf-8', JSON.stringify(o));
    if (
      req.headers.host !== new URL(base).host ||
      !req.url.startsWith('/') ||
      req.url.startsWith('//') ||
      req.url.includes('\\') ||
      !URL.canParse(req.url, base)
    )
      return json(403, {});
    const url = new URL(req.url, base),
      path = url.pathname;
    const paired = local || !!lan?.paired(req);
    try {
      if (req.method === 'GET') {
        if (path === '/healthz') return json(200, { ok: true });
        if (hosted && (path === '/' || (!paired && ['/map', '/index.html'].includes(path)))) {
          const page = (await readFile('deploy/enter.html', 'utf8'))
            .replace('data-auth="off"', paired ? 'data-auth="on"' : 'data-auth="off"')
            .replace(
              'data-digits="off"',
              process.env.SPOT_ACCESS_CODE ? 'data-digits="on"' : 'data-digits="off"',
            );
          return send(200, mime['.html'], page);
        }
        if (hosted && !paired && !entryAssets.has(path)) return json(401, {});
        if (hosted && path === '/api/phone-pass') return json(200, { status: lan.status(req) });
        if (path === '/phone' && local)
          return send(200, mime['.html'], (await cloudPhonePage()) || (await phonePage(lan)));
        if (path === '/icons.mjs') return send(200, mime['.mjs'], glyphs);
        if (path === '/features' && local)
          return json(200, {
            walk: !!process.env.AMAP_WEB_KEY,
            weather: !!process.env.AMAP_MCP_KEY,
            vision: !!(process.env.DASHSCOPE_API_KEY && process.env.DASHSCOPE_WORKSPACE_ID),
          });
        if (path === '/api/settings') {
          return json(200, {
            local,
            paired,
            hosted,
            live: paired && liveEnabled(),
            provider: provider(),
            phone: local && (!!lan || existsSync('private/手机预览.png')),
            key: paired && jsConfig() ? process.env.AMAP_JS_KEY : null,
            web: paired && canSearch,
            relay: paired && relay,
          });
        }
        if (path === '/api/coach-status' && paired) return json(200, { model: await probeModel() });
        if (path.startsWith('/_AMapService/') && paired) return await amapProxy(url, res);
        const file = permittedPath(path);
        if (file) {
          if (/\.(jpg|webp|wasm|task)$/.test(file)) res.setHeader('Cache-Control', 'private,max-age=3600');
          return send(200, mime[extname(file)], await readFile(file));
        }
        if (path === '/favicon.ico') return send(204, 'text/plain', '');
        return json(404, {});
      }
      if (req.method !== 'POST' || req.headers.origin !== base) return json(403, {});
      if (path === '/api/pair' && !local) {
        if (limited(req)) return json(429, {});
        const data = await jsonData(req, 220);
        const token = hosted && data?.ticket !== undefined ? lan.redeem(data.ticket) : lan.pair(data?.pair);
        if (!token) return json(limited(req, true) ? 429 : 401, {});
        res.setHeader('Set-Cookie', token);
        return json(200, { ok: true });
      }
      if (!paired) return json(401, {});
      if (hosted && path === '/api/phone-pass') {
        if (!spend(req, 1)) return json(429, {});
        const pass = await phonePass(lan, req);
        return pass ? json(200, pass) : json(401, {});
      }
      if (hosted && path === '/api/logout') {
        res.setHeader('Set-Cookie', lan.logout(req));
        return json(200, { ok: true });
      }
      if (path === '/api/live') {
        if (!liveEnabled()) return json(403, {});
        const data = await jsonData(req, 58000);
        if (data.consent !== true || data.destination !== 'qwen-rtc') return json(403, {});
        const today = new Date().toISOString().slice(0, 10);
        if (today !== rtcDay) {
          rtcDay = today;
          rtcCalls = 0;
        }
        if (!(rtcCalls < Number(process.env.LIVE_DAILY_LIMIT || 12))) return json(429, {});
        rtcCalls++;
        const ctrl = new AbortController();
        res.on('close', () => {
          if (!res.writableEnded) ctrl.abort();
        });
        return json(200, await negotiate(data, ctrl.signal));
      }
      if (path === '/api/coach' || path === '/api/recognize') {
        if (engaged >= capacity) return json(429, {});
        const data = await jsonData(req);
        if (engaged >= capacity) return json(429, {});
        if (data.consent !== true || provider() === 'off' || data.destination !== provider())
          return json(403, {});
        const today = new Date().toISOString().slice(0, 10);
        if (today !== day) {
          day = today;
          remaining = Number(process.env.COACH_DAILY_LIMIT || 300);
        }
        if (hosted && !(remaining > 0)) return json(429, {});
        remaining--;
        engaged++;
        const controller = new AbortController();
        res.on('close', () => {
          if (!res.writableEnded) controller.abort();
        });
        try {
          return json(200, await (path === '/api/recognize' ? recognize : coach)(data, controller.signal));
        } finally {
          engaged--;
        }
      }
      if ((path === '/api/geo' || path === '/api/walk') && canSearch) {
        const args = await jsonData(req, 1500);
        if (path === '/api/walk') args.action = 'walk';
        if (!spend(req, args.action === 'nearby' ? 2 : 1)) return json(429, {});
        if (relay) return json(200, await (await import('./local-map.mjs')).relayMap(args));
        const group = {
          place: 'search',
          nearby: 'search',
          district: 'search',
          forecast: 'weather',
          area: 'base',
          walk: 'base',
        }[args.action];
        if (typeof group !== 'string') return json(400, {});
        const query = async () => {
          const count = args.action === 'nearby' ? 2 : 1;
          const delay = hosted && group === 'search' ? searchDelay(count) : 0;
          if (delay < 0) return null;
          if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
          if (hosted && !reserve(group, count, ...caps[group])) return null;
          return geoQuery(args, process.env.AMAP_WEB_KEY);
        };
        // Only merge public-area queries. Never share nor queue the user's walking origin.
        const result = await (args.action === 'walk' ? query() : inflight(JSON.stringify(args), query));
        return result ? json(200, result) : json(429, {});
      }
      if (path === '/api/setup-map' && local) {
        const { key, code } = await jsonData(req, 300);
        if (![key, code].every((v) => typeof v === 'string' && /^[0-9a-zA-Z_-]{16,100}$/.test(v)))
          return json(422, {});
        const old = existsSync('.env.local') ? await readFile('.env.local', 'utf8') : '';
        const config =
          old.replace(/^(AMAP_JS_KEY|AMAP_SECURITY_CODE)=.*$/gm, '') +
          '\nAMAP_JS_KEY=' +
          key +
          '\nAMAP_SECURITY_CODE=' +
          code +
          '\n';
        await writeFile('.env.local', config, { mode: 0o600 });
        Object.assign(process.env, parseEnv(config));
        return json(200, { ok: true });
      }
      if (local && ['/walk', '/weather', '/vision'].includes(path)) {
        const d = await jsonData(req, 3800000);
        return json(
          200,
          path === '/walk'
            ? await walk(d, process.env.AMAP_WEB_KEY)
            : path === '/weather'
              ? await weather(d, process.env.AMAP_MCP_KEY)
              : await vision(d, {
                  key: process.env.DASHSCOPE_API_KEY,
                  workspace: process.env.DASHSCOPE_WORKSPACE_ID,
                }),
        );
      }
      return json(404, {});
    } catch (e) {
      if (e instanceof InvalidBody) return json(e.status, { error: e.message });
      return json(e.code === 'ENOENT' ? 404 : 502, { error: '本次请求未完成' });
    }
  };
}
if (process.argv.includes('--phone') && !hosted) {
  try {
    const config = phoneSetup();
    if (config) {
      const phone = https(
        { ...{ cert: config.cert, key: config.key, minVersion: 'TLSv1.2' } },
        handler(config.base, false),
      );
      phone.on('error', (e) => console.warn('手机预览未启动', e.code));
      phone.listen(config.port, config.addr, () => {
        lan = config;
        console.log('同一 Wi-Fi 预览二维码  ' + origin + '/phone');
      });
    }
  } catch (e) {
    console.error('手机证书初始化失败', e.code);
  }
}
if (hosted && process.env.SPOT_TLS_PORT) {
  const tls = Number(process.env.SPOT_TLS_PORT);
  const dir = process.env.CREDENTIALS_DIRECTORY;
  if (!dir || !Number.isInteger(tls) || tls < 1024 || tls > 65535 || String(tls) !== new URL(origin).port)
    throw Error('TLS 端口与站点配置不一致或缺少服务凭据');
  const secure = https(
    {
      key: await readFile(dir + '/tls-key'),
      cert: await readFile(dir + '/tls-chain'),
      minVersion: 'TLSv1.2',
      headersTimeout: 12000,
      requestTimeout: 20000,
    },
    handler(origin, false),
  );
  secure.maxConnections = 120;
  secure.listen(tls, '0.0.0.0', () => console.log('HTTPS ' + hostValue));
}
http(handler(origin, !hosted)).listen(port, '127.0.0.1', () => console.log('站这儿  ' + origin));
