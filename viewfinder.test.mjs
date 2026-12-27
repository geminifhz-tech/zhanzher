import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { openFeed } from './public/viewfinder.mjs';

function camera() {
  const track = Object.assign(new EventTarget(), {
    readyState: 'live',
    stop() {
      this.readyState = 'ended';
    },
  });
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  const video = Object.assign(new EventTarget(), {
    srcObject: null,
    videoWidth: 0,
    videoHeight: 0,
    readyState: 0,
    async play() {},
  });
  const devices = {
    async getUserMedia(options) {
      this.options = options;
      return stream;
    },
  };
  const controller = new AbortController();
  const start = (front = false) => openFeed(video, devices, front, controller.signal);
  return { start, controller, devices, video, track, stream };
}

test('相机已授权且 play 已完成时，仍要等第一帧可绘制再进入取景', async () => {
  const { start, devices, video, stream } = camera();
  let ready = false;
  const first = start().then((s) => {
    ready = true;
    return s;
  });
  await tick();
  assert.equal(devices.options.audio, false);
  assert.equal(devices.options.video.facingMode.ideal, 'environment');
  assert.equal(ready, false);
  video.readyState = 2;
  video.dispatchEvent(new Event('loadeddata'));
  await tick();
  assert.equal(ready, false);
  video.videoWidth = 1080;
  video.videoHeight = 1920;
  video.dispatchEvent(new Event('resize'));
  assert.equal(await first, stream);
  assert.equal(video.srcObject, stream);
});

test('已有有效画面的前置相机无需等待额外事件', async () => {
  const { start, devices, video, stream } = camera();
  Object.assign(video, { readyState: 4, videoWidth: 640, videoHeight: 480 });
  assert.equal(await start(true), stream);
  assert.equal(devices.options.video.facingMode.ideal, 'user');
});

test('拒绝权限或视频播放失败时没有可用的取景画面', async () => {
  const { start, devices, video, track } = camera();
  const acquire = devices.getUserMedia;
  devices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
  await assert.rejects(start(), { name: 'NotAllowedError' });
  assert.equal(video.srcObject, null);
  devices.getUserMedia = acquire;
  video.play = () => Promise.reject(new Error('no playback'));
  await assert.rejects(start(), /no playback/);
  assert.equal(track.readyState, 'ended');
  assert.equal(video.srcObject, null);
});

test('已经离开参考页的授权回调只释放旧镜头，不能覆盖新取景', async () => {
  const { start, controller, devices, video, track, stream } = camera();
  let accept;
  devices.getUserMedia = () =>
    new Promise((resolve) => {
      accept = resolve;
    });
  const pending = start();
  controller.abort();
  const replacement = {};
  video.srcObject = replacement;
  accept(stream);
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(track.readyState, 'ended');
  assert.equal(video.srcObject, replacement);
});

test('首帧到达前切到后台或摄像头断开会停止视频轨道', async () => {
  for (const reason of ['background', 'ended']) {
    const { start, controller, video, track } = camera();
    const pending = start();
    await tick();
    if (reason === 'background') controller.abort();
    else track.dispatchEvent(new Event('ended'));
    await assert.rejects(pending);
    assert.equal(video.srcObject, null);
    assert.equal(track.readyState, 'ended');
  }
});
