import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { jsonData, InvalidBody } from './request-body.mjs';

function req(parts, length) {
  const stream = Readable.from(parts);
  stream.headers = { 'content-length': length };
  return stream;
}
test('按字节计数，允许一个汉字横跨两个请求块', async () => {
  const b = Buffer.from('{"place":"广州塔"}');
  const parts = [b.subarray(0, 12), b.subarray(12)];
  assert.deepEqual(await jsonData(req(parts), b.length), { place: '广州塔' });
  await assert.rejects(jsonData(req(parts), b.length - 1), { status: 413 });
  await assert.rejects(jsonData(req([], String(b.length)), b.length - 1), { status: 413 });
});
test('请求解析拒绝非对象和无效 JSON，错误不带原文', async () => {
  for (const value of ['', 'null', '42', '[]', '"sample"', '{"privateInput":']) {
    await assert.rejects(
      jsonData(req([Buffer.from(value)])),
      (err) => err instanceof InvalidBody && err.status === 400 && !err.message.includes('privateInput'),
    );
  }
});
