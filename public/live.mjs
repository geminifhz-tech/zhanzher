// Optional WebRTC path. Audio and the cropped view only leave after session.created.
export function startTalk(source, context, onState, onEnd) {
  const abort = new AbortController();
  let done = false,
    connected = false,
    pc,
    mic,
    video,
    remote,
    timeout,
    capture;
  const close = () => {
    if (done) return;
    done = true;
    clearTimeout(timeout);
    clearInterval(capture);
    abort.abort();
    for (const s of [mic, video]) s?.getTracks().forEach((t) => t.stop());
    pc?.close();
    if (remote) {
      remote.pause();
      remote.srcObject = null;
      remote.remove();
    }
  };
  const stop = (message) => {
    if (!done) {
      close();
      onEnd(message);
    }
  };
  async function run() {
    if (!window.RTCPeerConnection || !source.captureStream || !navigator.mediaDevices) throw Error();
    timeout = setTimeout(() => stop('通话连接超时，已停止传输'), 24000);
    mic = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: false,
    });
    if (done) {
      mic.getTracks().forEach((t) => t.stop());
      return;
    }
    pc = new RTCPeerConnection({ iceServers: [] });
    remote = document.createElement('audio');
    remote.autoplay = true;
    remote.setAttribute('playsinline', '');
    document.body.append(remote);
    pc.onconnectionstatechange = () => {
      if (['failed', 'disconnected', 'closed'].includes(pc.connectionState)) stop('通话已断开');
    };
    pc.ontrack = (e) => {
      if (done || e.track.kind !== 'audio') return;
      remote.srcObject = new MediaStream([e.track]);
      remote.play().catch(() => stop('浏览器未允许播放语音，请重新连接'));
    };
    const c = document.createElement('canvas'),
      g = c.getContext('2d', { alpha: false });
    const k = 640 / Math.max(source.width, source.height);
    c.width = Math.max(2, 2 * Math.round((k * source.width) / 2));
    c.height = Math.max(2, 2 * Math.round((k * source.height) / 2));
    video = c.captureStream(2);
    const audioTrack = mic.getAudioTracks()[0],
      imageTrack = video.getVideoTracks()[0];
    audioTrack.onended = () => stop('麦克风已关闭');
    audioTrack.enabled = imageTrack.enabled = false;
    pc.addTrack(audioTrack, mic);
    pc.addTrack(imageTrack, video);
    const events = pc.createDataChannel('oai-events');
    function listen(channel) {
      channel.onmessage = (event) => {
        if (done) return;
        let e;
        try {
          e = JSON.parse(event.data);
        } catch {
          return;
        }
        if (e.type === 'error') {
          stop('实时模型暂不可用');
          return;
        }
        if (e.type !== 'session.created' || connected || document.hidden) return;
        const session = {
          modalities: ['text', 'audio'],
          instructions: context,
          turn_detection: {
            type: 'server_vad',
            silence_duration_ms: 620,
            threshold: 0.5,
            prefix_padding_ms: 350,
          },
        };
        try {
          channel.send(JSON.stringify({ type: 'session.update', event_id: 'spot_' + Date.now(), session }));
        } catch {
          return stop('会话配置失败，已断开');
        }
        connected = true;
        const draw = () => {
          if (!done && !document.hidden) g.drawImage(source, 0, 0, c.width, c.height);
        };
        audioTrack.enabled = imageTrack.enabled = true;
        draw();
        capture = setInterval(draw, 500);
        clearTimeout(timeout);
        timeout = setTimeout(() => stop('本次通话已满两分钟，传输已停止'), 120000);
        onState();
      };
    }
    listen(events);
    pc.ondatachannel = (e) => listen(e.channel);
    await pc.setLocalDescription(await pc.createOffer());
    if (pc.iceGatheringState !== 'complete' && !done)
      await new Promise((resolve) => {
        pc.onicegatheringstatechange = () => {
          if (pc.iceGatheringState === 'complete') resolve();
        };
        abort.signal.addEventListener('abort', resolve, { once: true });
      });
    if (done) return;
    const res = await fetch('/api/live', {
      method: 'POST',
      redirect: 'error',
      signal: abort.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ destination: 'qwen-rtc', consent: true, sdp: pc.localDescription.sdp }),
    });
    if (!res.ok) throw Error();
    await pc.setRemoteDescription({ type: 'answer', sdp: (await res.json()).sdp });
  }
  run().catch(() => stop('无法连接语音，请检查麦克风权限和网络'));
  return {
    close,
    get connected() {
      return connected;
    },
  };
}
