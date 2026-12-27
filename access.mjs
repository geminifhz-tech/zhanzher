import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, mkdirSync, chmodSync } from 'node:fs';
import { randomBytes, timingSafeEqual, X509Certificate } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { isIPv4 } from 'node:net';
import { resolve } from 'node:path';
import QRCode from 'qrcode';
import { parseEnv } from 'node:util';

export async function cloudPhonePage() {
  if (!existsSync('private/cloud.env') || !existsSync('private/手机预览.png')) return null;
  const { PUBLIC_ORIGIN, PREVIEW_CODE } = parseEnv(readFileSync('private/cloud.env', 'utf8'));
  if (
    !PUBLIC_ORIGIN ||
    new URL(PUBLIC_ORIGIN).origin !== PUBLIC_ORIGIN ||
    !PUBLIC_ORIGIN.startsWith('https://') ||
    !PREVIEW_CODE
  )
    return null;
  const address = PUBLIC_ORIGIN + '/#pair=' + encodeURIComponent(PREVIEW_CODE);
  const qr = await QRCode.toDataURL(address, { width: 540, margin: 4, errorCorrectionLevel: 'M' });
  return (
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
    '<title>站这儿 · 扫码跟拍</title><style>*{box-sizing:border-box}body{margin:0;min-height:100dvh;background:#edf3fb;color:#172335;display:grid;place-items:center;padding:24px;font:16px/1.65 system-ui}main{width:min(100%,410px);background:white;border-radius:26px;box-shadow:0 14px 50px #173a6714;text-align:center;padding:24px}img{width:min(100%,290px);display:block;margin:auto}h1{font-size:23px;margin:0}p{margin:6px auto 12px}small{color:#566681;display:block}a{display:block;margin-top:15px;text-decoration:none;color:#176afa}</style>' +
    '<main><h1>站这儿 · 扫码跟拍</h1><small>云端 HTTPS · 可使用手机流量</small><img alt="私人配对二维码" src="' +
    qr +
    '"><p>用手机相机扫码，在 Safari 或 Chrome 打开。点「以图找机位」，试试江畔样片。</p><small>确认识图或打开「AI 看画面」后，才向模型发送缩略图。</small><small>二维码和云端链接含内测权限，请勿公开转发。</small><a href="' +
    address +
    '" rel="noreferrer">在此浏览器打开云端版</a><a href="/">回到本机地图</a></main></html>'
  );
}

export function hostedAccess(secureOrigin, code, accessCode = '', now = Date.now) {
  const url = new URL(secureOrigin);
  if (url.protocol !== 'https:' || url.origin !== secureOrigin || !code || code.length < 12)
    throw Error('公开实例必须提供不带末尾斜杠的 HTTPS PUBLIC_ORIGIN 和至少 12 字符的 PREVIEW_CODE');
  if (accessCode && !/^[0-9]{8}$/.test(accessCode)) throw Error('SPOT_ACCESS_CODE 应为 8 位数字');
  const sessions = new Map(),
    lifetime = 8 * 3600,
    scanTime = 300000;
  const cookie = (value) =>
    '__Host-spot=' +
    value +
    '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=' +
    (value ? lifetime : 0);
  const same = (a, b) =>
    typeof a === 'string' &&
    Buffer.byteLength(a) === Buffer.byteLength(b) &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b));
  const key = (req) =>
    req.headers.cookie
      ?.split('; ')
      .find((x) => x.startsWith('__Host-spot='))
      ?.slice(12);
  const lookup = (req) => {
    const current = sessions.get(key(req));
    return current && current.until > now() ? current : null;
  };
  function issue() {
    const time = now();
    if (sessions.size >= 4096) {
      for (const [k, s] of sessions) if (s.until <= time) sessions.delete(k);
      if (sessions.size >= 4096) return null;
    }
    const session = randomBytes(24).toString('hex');
    sessions.set(session, { until: time + lifetime * 1000 });
    return cookie(session);
  }
  return {
    paired: (req) => !!lookup(req),
    pair: (value) => (same(value, code) || (accessCode && same(value, accessCode)) ? issue() : null),
    logout(req) {
      sessions.delete(key(req));
      return cookie('');
    },
    phone(req) {
      const owner = lookup(req);
      if (!owner) return null;
      const time = now();
      if (!owner.ticket || owner.expires <= time) {
        owner.ticket = randomBytes(24).toString('base64url');
        owner.expires = Math.min(owner.until, time + scanTime);
        owner.used = false;
      }
      return { link: secureOrigin + '/#ticket=' + owner.ticket, ttl: owner.expires - time };
    },
    status(req) {
      const owner = lookup(req);
      if (!owner) return 'signed-out';
      return owner.used ? 'opened' : owner.ticket && owner.expires > now() ? 'ready' : 'expired';
    },
    redeem(ticket) {
      if (typeof ticket !== 'string' || !/^[a-zA-Z0-9_-]{32}$/.test(ticket)) return null;
      const time = now();
      for (const owner of sessions.values()) {
        if (owner.ticket === ticket && owner.expires > time && owner.until > time) {
          // Consume synchronously before issuing an independent mobile session.
          owner.ticket = null;
          owner.used = true;
          return issue();
        }
      }
      return null;
    },
  };
}

export async function phonePass(gate, req) {
  const pass = gate.phone(req);
  if (!pass) return null;
  const qr = await QRCode.toDataURL(pass.link, {
    scale: 9,
    margin: 4,
    errorCorrectionLevel: 'M',
    color: { dark: '#101c30', light: '#ffffff' },
  });
  return { qr, ttl: pass.ttl };
}

export function phoneSetup() {
  const ips = Object.values(networkInterfaces())
    .flat()
    .filter(
      (p) =>
        !p.internal &&
        p.family === 'IPv4' &&
        /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(p.address),
    );
  const addr = process.env.PHONE_IP || ips[0]?.address;
  if (!addr || !isIPv4(addr) || !ips.some((i) => i.address === addr) || process.env.PHONE === 'off')
    return null;
  const port = Number(process.env.PHONE_PORT || 4174);
  const base = 'https://' + addr + ':' + port;
  const dir = resolve('private');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const userCert = !!(process.env.PHONE_CERT && process.env.PHONE_KEY);
  const keyPath = userCert ? process.env.PHONE_KEY : resolve(dir, addr + '-key.pem');
  const certPath = userCert ? process.env.PHONE_CERT : resolve(dir, addr + '-cert.pem');
  if (
    !userCert &&
    (!existsSync(certPath) ||
      !existsSync(keyPath) ||
      Date.parse(new X509Certificate(readFileSync(certPath)).validTo) < Date.now() + 86400000)
  ) {
    execFileSync(
      'openssl',
      [
        'req',
        '-new',
        '-x509',
        '-nodes',
        '-newkey',
        'rsa:2048',
        '-days',
        '14',
        '-sha256',
        '-subj',
        '/CN=' + addr,
        '-addext',
        'subjectAltName=IP:' + addr,
        '-addext',
        'extendedKeyUsage=serverAuth',
        '-addext',
        'basicConstraints=critical,CA:FALSE',
        '-keyout',
        keyPath,
        '-out',
        certPath,
      ],
      { stdio: 'pipe' },
    );
    chmodSync(keyPath, 0o600);
  }
  const key = readFileSync(keyPath),
    cert = readFileSync(certPath);
  const pairing = randomBytes(24).toString('hex');
  const session = randomBytes(24).toString('hex');
  const same = (a, b) =>
    typeof a === 'string' &&
    Buffer.byteLength(a) === Buffer.byteLength(b) &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b));
  const link = base + '/#pair=' + pairing;
  return {
    base,
    addr,
    port,
    key,
    cert,
    link,
    userCert,
    fingerprint: new X509Certificate(cert).fingerprint256,
    paired: (req) =>
      same(
        req.headers.cookie
          ?.split('; ')
          .find((x) => x.startsWith('__Host-spot='))
          ?.slice(12),
        session,
      ),
    pair: (val) =>
      same(val, pairing)
        ? '__Host-spot=' + session + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=28800'
        : null,
  };
}
export async function phonePage(config) {
  const qr = config
    ? await QRCode.toDataURL(config.link, { width: 440, margin: 4, errorCorrectionLevel: 'M' })
    : '';
  return (
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>站这儿 · 手机预览</title><style>body{font:16px/1.65 system-ui;background:#f1f5fc;color:#182338;margin:0;padding:24px}main{background:white;border-radius:26px;box-shadow:0 10px 45px #29366912;max-width:410px;margin:0 auto;padding:27px;text-align:center}h1{font-size:25px;margin:8px}p{margin:8px 0}img{display:block;width:min(310px,100%);margin:auto}a{color:#1266f5}small,summary{font-size:13px;color:#67778d;overflow-wrap:anywhere}summary{cursor:pointer}details{margin:12px 0}</style><main><b>站这儿 · 手机预览</b>' +
    (config
      ? '<h1>连同一 Wi-Fi，扫码试拍</h1><img src="' +
        qr +
        '" alt="配对二维码"><p>用手机相机扫码，在 Safari 或 Chrome 打开。点击机位，选择「跟拍」，再允许使用相机。</p><small>' +
        config.base +
        ' · 私人配对码请勿转发</small>' +
        (config.userCert
          ? ''
          : '<p><small>本机使用临时开发证书。若手机不信任该证书，请使用受信任的 HTTPS 证书，或先在电脑打开原型体验。不要在未知网络中使用。</small></p><details><summary>开发证书 SHA-256 指纹</summary><small>' +
            config.fingerprint +
            '</small></details>')
      : '<p>局域网预览未启动，请确认电脑已连接 Wi-Fi 或检查证书配置。</p>') +
    '<p><a href="/">回到机位地图</a></p></main></html>'
  );
}
