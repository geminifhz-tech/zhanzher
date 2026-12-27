import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile, chmod } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const dir = 'private';
await mkdir(dir, { mode: 0o700, recursive: true });
await chmod(dir, 0o700);
const path = dir + '/cloud.env';
if (process.argv[2]) {
  const origin = new URL(process.argv[2]);
  if (origin.origin !== process.argv[2] || origin.protocol !== 'https:')
    throw Error('请传入 HTTPS 站点地址，不带末尾斜杠');
  const template = await readFile('deploy/cloud.env.example', 'utf8');
  await writeFile(
    path,
    template
      .replace('https://photo.example.com', origin.origin)
      .replace('PREVIEW_CODE=', 'PREVIEW_CODE=' + randomBytes(24).toString('hex')),
    { mode: 0o600, flag: 'wx' },
  );
}
const env = parseEnv(await readFile(path, 'utf8'));
if (!env.PUBLIC_ORIGIN?.startsWith('https://') || env.PREVIEW_CODE?.length < 12 || !env.PREVIEW_CODE)
  throw Error('预览配置未完成');
const data = env.PUBLIC_ORIGIN + '/#pair=' + encodeURIComponent(env.PREVIEW_CODE);
await writeFile(
  dir + '/手机预览.png',
  await QRCode.toBuffer(data, { width: 680, margin: 4, errorCorrectionLevel: 'M' }),
  { mode: 0o600 },
);
console.log('已准备私有配对二维码，站点为 ' + env.PUBLIC_ORIGIN + '。请在 HTTPS 验证成功后扫码。');
