// The Web Service key is IP-limited to the hosted instance. Only relay map requests.
import { parseEnv } from 'node:util';
import { readFile } from 'node:fs/promises';
let cookie = '',
  pairing;
export async function relayMap(payload) {
  const env = parseEnv(await readFile('private/cloud.env', 'utf8'));
  const origin = env.PUBLIC_ORIGIN;
  if (!origin || new URL(origin).origin !== origin || !origin.startsWith('https://'))
    throw Error('云端未配置');
  const post = (path, data) =>
    fetch(origin + path, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(14000),
      headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  async function auth() {
    const r = await post('/api/pair', { pair: env.PREVIEW_CODE });
    if (!r.ok) throw Error('配对未完成');
    cookie = r.headers.get('set-cookie').split(';')[0];
  }
  const signIn = () =>
    (pairing ??= auth().finally(() => {
      pairing = null;
    }));
  if (!cookie) await signIn();
  let result = await post('/api/geo', payload);
  if (result.status === 401) {
    await signIn();
    result = await post('/api/geo', payload);
  }
  if (!result.ok) throw Error('无法访问高德');
  return result.json();
}
