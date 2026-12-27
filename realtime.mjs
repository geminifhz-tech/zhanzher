// Separate opt-in, disabled unless explicitly configured. There is no fallback between providers.
export function liveEnabled(env = process.env) {
  return (
    env.SPOT_LIVE_PROVIDER === 'qwen-rtc' &&
    !!env.DASHSCOPE_API_KEY &&
    /^[a-zA-Z0-9][a-zA-Z0-9-]{0,62}$/.test(env.DASHSCOPE_WORKSPACE_ID || '')
  );
}
export async function negotiate(input, signal, net = fetch, env = process.env) {
  const sdp = input?.sdp;
  if (
    !liveEnabled(env) ||
    input?.consent !== true ||
    input?.destination !== 'qwen-rtc' ||
    typeof sdp !== 'string' ||
    sdp.length > 48000 ||
    !/^v=0\r?\n/.test(sdp) ||
    !/^m=audio /m.test(sdp) ||
    !/^m=video /m.test(sdp) ||
    !/^m=application /m.test(sdp)
  )
    throw Error('Invalid offer');
  const url =
    'https://' +
    env.DASHSCOPE_WORKSPACE_ID +
    '.cn-beijing.maas.aliyuncs.com/api/v1/webrtc/realtime?model=qwen3.8-omni-flash-realtime';
  const res = await net(url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.DASHSCOPE_API_KEY, 'Content-Type': 'application/sdp' },
    body: sdp,
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12000)]) : AbortSignal.timeout(12000),
  });
  if (!res.ok) throw Error('Unavailable');
  const answer = await res.text();
  if (!/^v=0\r?\n/.test(answer) || answer.length > 65536) throw Error('No SDP');
  return { sdp: answer };
}
