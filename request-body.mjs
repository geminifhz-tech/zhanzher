// Keep invalid client input separate from provider failures without reflecting request data.
export class InvalidBody extends Error {
  constructor(status) {
    super(status === 413 ? '请求体过大' : '需要 JSON 对象');
    this.status = status;
  }
}

export async function jsonData(request, limit = 640000) {
  const ensureSize = (size) => {
    if (size > limit) throw new InvalidBody(413);
  };
  ensureSize(Number(request.headers['content-length']));
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    ensureSize(bytes);
    chunks.push(chunk);
  }
  let value;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new InvalidBody(400);
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new InvalidBody(400);
  return value;
}
