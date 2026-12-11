export async function readProviderBody(response) {
  if (!response.body) throw new Error('Missing provider response.');
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  let finished = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) { finished = true; break; }
      size += value.byteLength;
      if (size > 64 * 1024) throw new Error('Provider response too large.');
      chunks.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally {
    if (!finished) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
