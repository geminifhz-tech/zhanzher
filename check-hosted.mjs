import { spawn } from 'node:child_process';
import { randomBytes, randomInt } from 'node:crypto';
import { once } from 'node:events';
import assert from 'node:assert/strict';
const url = 'https://photo.example.com',
  pass = randomBytes(22).toString('hex');
const accessCode = String(randomInt(10000000, 100000000));
const port = '48167';
const server = spawn(process.execPath, ['server.mjs'], {
  cwd: new URL('.', import.meta.url),
  env: {
    ...process.env,
    SPOT_LIVE_PROVIDER: 'off',
    SPOT_TLS_PORT: '',
    COACH_PROVIDER: 'off',
    PORT: port,
    PUBLIC_ORIGIN: url,
    PREVIEW_CODE: pass,
    SPOT_ACCESS_CODE: accessCode,
  },
});
async function call(path, cookie = '', body, origin = url) {
  const { request } = await import('node:http');
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method: body ? 'POST' : 'GET',
        headers: {
          Host: 'photo.example.com',
          Origin: origin,
          Cookie: cookie,
          'Content-Type': 'application/json',
        },
      },
      (res) => {
        const data = [];
        res.on('data', (b) => data.push(b));
        res.on('end', () =>
          resolve({
            code: res.statusCode,
            type: res.headers['content-type'],
            cookie: res.headers['set-cookie']?.[0]?.split(';')[0],
            data: Buffer.concat(data).toString(
              res.headers['content-type'] === 'image/webp' ? 'latin1' : 'utf8',
            ),
          }),
        );
      },
    );
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}
try {
  await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => {
      throw Error('启动未完成');
    }),
  ]);
  const page = (await call('/')).data;
  assert.match(page, /访问码/);
  assert.match(page, /data-auth="off"/);
  assert.ok(!page.includes(accessCode) && !page.includes(pass));
  assert.match((await call('/map')).data, /访问码/);
  for (const path of ['/pair.mjs', '/entry.css', '/photos/hero.jpg', '/photos/camera.jpg'])
    assert.equal((await call(path)).code, 200);
  for (const name of [
    'meili',
    'meili-portrait',
    'westlake',
    'westlake-portrait',
    'daybreak',
    'daybreak-portrait',
  ]) {
    const cover = await call('/photos/' + name + '.webp');
    assert.equal(cover.code, 200);
    assert.equal(cover.type, 'image/webp');
    assert.ok(cover.data.startsWith('RIFF') && cover.data.slice(8, 12) === 'WEBP');
  }
  for (const path of ['/main.mjs', '/api/phone-pass', '/photos/atlas.jpg', '/photos/private.webp'])
    assert.equal((await call(path)).code, 401);
  assert.equal((await call('/api/phone-pass', '', {})).code, 401);
  assert.equal((await call('/api/pair', '', { ticket: 'invalid' })).code, 401);
  assert.equal((await call('/api/pair', '', [])).code, 400);
  assert.equal((await call('/api/pair', '', { pair: 'x'.repeat(230) })).code, 413);
  const user = await call('/api/pair', '', { pair: accessCode });
  assert.equal(user.code, 200);
  const qr = await call('/api/phone-pass', user.cookie, {});
  assert.equal(qr.code, 200);
  assert.match(JSON.parse(qr.data).qr, /^data:image\/png;base64,/);
  assert.equal(JSON.parse((await call('/api/phone-pass', user.cookie)).data).status, 'ready');
  assert.equal((await call('/api/phone-pass', user.cookie, {}, 'https://example.org')).code, 403);
  assert.equal((await call('/api/logout', user.cookie, {})).code, 200);
  assert.equal((await call('/api/settings', user.cookie)).code, 401);
  assert.equal((await call('/api/settings')).code, 401);
  assert.equal((await call('/api/geo', '', { action: 'place' })).code, 401);
  assert.equal((await call('/api/recognize', '', {})).code, 401);
  assert.equal((await call('/api/pair', '', { pair: 'bad' })).code, 401);
  assert.equal((await call('/api/pair', '', { pair: pass }, 'https://example.org')).code, 403);
  const { cookie } = await call('/api/pair', '', { pair: pass });
  assert.ok(cookie?.startsWith('__Host-spot='));
  assert.match((await call('/', cookie)).data, /data-auth="on"/);
  assert.match((await call('/map', cookie)).data, /附近机位/);
  assert.equal((await call('/api/setup-map', cookie, {})).code, 404);
  assert.equal((await call('/api/coach', cookie, { destination: 'ark', consent: true })).code, 403);
  assert.equal((await call('/api/live', cookie, { destination: 'qwen-rtc', consent: true })).code, 403);
  assert.equal(
    (await call('/api/recognize', cookie, { destination: 'deepseek', consent: false })).code,
    403,
  );
  for (const path of [
    '/main.mjs',
    '/motion.mjs',
    '/polish.css',
    '/discover.mjs',
    '/light.mjs',
    '/crowds.mjs',
    '/timing.mjs',
    '/timing.css',
    '/geometry.mjs',
    '/discover.css',
    '/map.mjs',
    '/shoot.mjs',
    '/viewfinder.mjs',
    '/camera.css',
    '/feedback.mjs',
    '/live.mjs',
    '/icons.mjs',
    '/vision_bundle.mjs',
    '/photos/hero.jpg',
    '/wasm/vision_wasm_internal.wasm',
    '/models/pose.task',
  ])
    assert.equal((await call(path, cookie)).code, 200, path);
  for (const path of [
    '/phone',
    '/.env.local',
    '/private/volc-ssh.sock',
    '/legacy.html',
    '/host.mjs',
    '/request-body.mjs',
    '/area.mjs',
    '/qianyu.mjs',
    '/private/flow.env',
    '/private/flow-setup.mjs',
    '/quota.mjs',
    '/geo-quota.json',
  ])
    assert.equal((await call(path, cookie)).code, 404);
  console.log('云端模式验证通过 · 配对、来源校验、资源、接口隔离和模型默认关闭');
} finally {
  server.kill('SIGTERM');
}
