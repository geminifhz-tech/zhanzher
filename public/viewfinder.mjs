// Opening a stream and receiving a drawable frame are separate events on mobile.
// An abandoned permission prompt may still deliver a stream after the user leaves.
export async function openFeed(video, devices, front, signal) {
  const stream = await devices.getUserMedia({
    video: {
      facingMode: { ideal: front ? 'user' : 'environment' },
      width: { ideal: 1920 },
      height: { ideal: 1080 },
      frameRate: { ideal: 24, max: 30 },
    },
    audio: false,
  });
  const track = stream.getVideoTracks()[0];
  try {
    if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    if (!track || track.readyState === 'ended') throw new Error('No video track');
    video.muted = true;
    video.srcObject = stream;
    await new Promise((resolve, reject) => {
      let playing = false;
      const finish = (error) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
        track.removeEventListener('ended', fail);
        video.removeEventListener('error', fail);
        for (const event of events) video.removeEventListener(event, check);
        if (error) reject(error);
        else resolve();
      };
      const check = () => {
        if (
          playing &&
          video.srcObject === stream &&
          video.readyState >= 2 &&
          video.videoWidth > 0 &&
          video.videoHeight > 0
        )
          finish();
      };
      const cancel = () => finish(new DOMException('Cancelled', 'AbortError'));
      const fail = () => finish(new Error('Video unavailable'));
      const events = ['loadeddata', 'playing', 'canplay', 'resize'];
      const timer = setTimeout(fail, 10000);
      signal.addEventListener('abort', cancel, { once: true });
      track.addEventListener('ended', fail, { once: true });
      video.addEventListener('error', fail, { once: true });
      for (const event of events) video.addEventListener(event, check);
      try {
        Promise.resolve(video.play()).then(() => {
          playing = true;
          check();
        }, finish);
      } catch (error) {
        finish(error);
      }
    });
    if (signal.aborted || track.readyState === 'ended') throw new DOMException('Cancelled', 'AbortError');
    return stream;
  } catch (error) {
    if (video.srcObject === stream) video.srcObject = null;
    stream.getTracks().forEach((t) => t.stop());
    throw error;
  }
}
