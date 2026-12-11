import { readProviderBody } from './readResponse.mjs';

export async function extractWithDeepSeek(image, type, { apiKey, providerFetch = fetch, signal }) {
  const form = new FormData();
  const extension = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[type];
  form.set('purpose', 'text_recognition');
  form.set('file', new Blob([image], { type }), `screenshot.${extension}`);
  const response = await providerFetch('https://api.deepseek.com/v1/tools/ocr', {
    method: 'POST', redirect: 'error', signal,
    headers: { Authorization: `Bearer ${apiKey}` }, body: form,
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error('OCR provider request failed.');
  }
  const result = await readProviderBody(response);
  if (result?.error || result?.object !== 'ocr.result' || result.purpose !== 'text_recognition'
      || result.page_count !== 1 || !Array.isArray(result.pages) || result.pages.length !== 1
      || result.pages[0]?.index !== 0 || result.pages[0].finish_reason !== 'stop'
      || typeof result.pages[0].text !== 'string') throw new Error('Incomplete OCR result.');
  // The OCR API includes region markers and coordinates even in text recognition mode.
  const text = result.pages[0].text
    .replace(/<[|｜]box[|｜]>[\s\S]*?<(?:[|｜]\/box|\/[|｜]box)[|｜]>/g, '')
    .replace(/<(?:[|｜]\/?ref|\/[|｜]ref)[|｜]>/g, '');
  if (!text.trim()) throw new Error('No readable text.');
  return { text };
}
