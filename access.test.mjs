import test from 'node:test';
import assert from 'node:assert/strict';
import { hostedAccess } from './access.mjs';
const host = 'https://photo.example.org:8443',
  owner = 'only-for-unit-tests',
  pin = '52914086';
const client = (cookie) => ({ headers: { cookie: cookie.split(';')[0] } });
const ticket = (pass) => new URLSearchParams(new URL(pass.link).hash.slice(1)).get('ticket');
test('访客共享访问码且会话独立，扫码后不能再次使用同一二维码', () => {
  const gate = hostedAccess(host, owner, pin);
  assert.equal(gate.pair('12345678'), null);
  assert.equal(gate.phone({ headers: {} }), null);
  const a = client(gate.pair(pin)),
    b = client(gate.pair(pin));
  assert.notEqual(a.headers.cookie, b.headers.cookie);
  const pass = gate.phone(a);
  assert.equal(new URL(pass.link).origin, host);
  assert.equal(new URL(pass.link).search, '');
  assert.ok(!pass.link.includes(pin) && !pass.link.includes(owner));
  assert.equal(gate.phone(a).link, pass.link);
  assert.notEqual(gate.phone(b).link, pass.link);
  assert.equal(gate.redeem(pin), null);
  assert.equal(gate.pair(ticket(pass)), null);
  const phone = client(gate.redeem(ticket(pass)));
  assert.equal(gate.redeem(ticket(pass)), null);
  assert.equal(gate.status(a), 'opened');
  assert.equal(gate.status(b), 'ready');
  assert.notEqual(gate.phone(a).link, pass.link);
  assert.ok(gate.paired(phone));
  assert.match(gate.logout(a), /Max-Age=0/);
  assert.ok(!gate.paired(a) && gate.paired(b) && gate.paired(phone));
});
test('手机二维码五分钟失效，退出和会话过期都会撤销未使用的二维码', () => {
  let time = 100000;
  const gate = hostedAccess(host, owner, pin, () => time);
  const web = client(gate.pair(pin));
  const pass = gate.phone(web);
  assert.equal(pass.ttl, 300000);
  time += 300000;
  assert.equal(gate.status(web), 'expired');
  assert.equal(gate.redeem(ticket(pass)), null);
  const next = gate.phone(web);
  assert.notEqual(pass.link, next.link);
  gate.logout(web);
  assert.equal(gate.redeem(ticket(next)), null);
  const user = client(gate.pair(owner));
  time += 8 * 3600000 - 1000;
  const last = gate.phone(user);
  assert.equal(last.ttl, 1000);
  time += 1000;
  assert.equal(gate.redeem(ticket(last)), null);
  assert.equal(gate.paired(user), false);
});
test('未设置访客码时只接受原配置，空值不能通过验证', () => {
  assert.throws(() => hostedAccess(host, owner, '123'));
  const gate = hostedAccess(host, owner);
  for (const value of [null, '', undefined, 12345678, '12345678']) assert.equal(gate.pair(value), null);
  assert.ok(gate.pair(owner));
});
