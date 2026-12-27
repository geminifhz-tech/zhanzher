import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from './scripts/check-secrets.mjs';

test('即使已被 Git 跟踪也拒绝凭据、登录二维码与申报个人资料', () => {
  for (const path of [
    '.env.local',
    'nested/prod.env',
    'private/cloud.env',
    'docs/评委访问信息.txt',
    'private/参赛提交/官方.pdf',
    'docs/手机预览.png',
    'deploy/test.key',
    'cert.pem',
    'token.p12',
    'online.zip',
  ]) {
    assert.equal(check(path, Buffer.alloc(0)), '私有路径', path);
  }
});
test('环境示例必须留空，代码中的敏感内容不会出现在检查输出', () => {
  const fake = 'sk-' + 'a'.repeat(24);
  for (const sample of [
    fake,
    'Bearer ' + 'x'.repeat(30),
    '#ticket=' + 'x'.repeat(32),
    '?key=' + '3'.repeat(32),
  ]) {
    const reason = check('src/sample.mjs', Buffer.from(sample));
    assert.ok(reason && !reason.includes(sample));
  }
  assert.equal(
    check('deploy/cloud.env.example', Buffer.from('SPOT_ACCESS_CODE=' + '12345678')),
    '示例配置非空',
  );
  assert.equal(check('.env.example', Buffer.from('AMAP_JS_KEY=\nPORT=4173')), undefined);
  assert.equal(check('guide.pdf', Buffer.from('文档中的本地值'), ['本地值']), '匹配本机私有配置');
});
