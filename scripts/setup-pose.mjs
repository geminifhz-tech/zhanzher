// Download only the pinned upstream MediaPipe model. Never replace an existing file.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
const model = new URL('../public/models/pose.task', import.meta.url);
const sha256 = '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a';
const url =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
function check(data) {
  if (createHash('sha256').update(data).digest('hex') !== sha256)
    throw Error('姿态模型校验不通过，请核对来源及版本。');
}
try {
  check(await readFile(model));
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
  const response = await fetch(url, { signal: AbortSignal.timeout(90000) });
  if (!response.ok) throw Error('姿态模型下载失败 HTTP ' + response.status, { cause: e });
  const bytes = Buffer.from(await response.arrayBuffer());
  check(bytes);
  await mkdir(new URL('.', model), { recursive: true });
  await writeFile(model, bytes, { flag: 'wx' });
}
console.log('Pose Landmarker Lite 已校验，可用于本机姿态引导。');
