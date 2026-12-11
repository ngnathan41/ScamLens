import type { OcrProgress, OcrRequest, OcrResponse } from './ocrTypes';

export type { OcrProgress } from './ocrTypes';

export type OcrEngine = 'local' | 'deepseek';

interface ExtractOptions {
  engine?: OcrEngine;
  signal?: AbortSignal;
  onProgress?: (progress: OcrProgress) => void;
}

const allowedTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);
const maxBytes = 10 * 1024 * 1024;
const maxPixels = 16_000_000;
const timeoutMs = 90_000;

async function validateScreenshot(file: File) {
  if (!allowedTypes.has(file.type)) throw new Error('Choose a PNG, JPEG, or WebP screenshot.');
  if (file.size === 0) throw new Error('This file is empty. Choose another screenshot.');
  if (file.size > maxBytes) throw new Error('This screenshot is too large. Try a smaller picture or paste the message.');

  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new Error('This image could not be opened. Choose a valid PNG, JPEG, or WebP screenshot.');
  }
  try {
    if (!image.width || !image.height || image.width * image.height > maxPixels) {
      throw new Error('This screenshot is too large. Try cropping it to show just the message, or paste the message.');
    }
  } finally {
    image.close();
  }
}

export function extractScreenshot(file: File, { engine = 'local', signal, onProgress }: ExtractOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    let worker: Worker | undefined;
    const controller = new AbortController();
    let done = false;
    let lastProgress = '';

    function finish(error?: Error, text?: string) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      worker?.terminate();
      controller.abort();
      if (error) reject(error);
      else resolve(text!);
    }

    function abort() {
      finish(new DOMException('Screenshot extraction cancelled.', 'AbortError'));
    }

    const timer = setTimeout(() => finish(new Error('Reading this screenshot took too long. Try a smaller, clearer image or paste the text.')), timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) {
      abort();
      return;
    }

    void (async () => {
      try {
        await validateScreenshot(file);
        if (done) return;

        if (engine === 'deepseek') {
          onProgress?.({ stage: 'DeepSeek is reading your screenshot' });
          if (done) return;
          const response = await fetch('/api/ocr', {
            method: 'POST', headers: { 'Content-Type': file.type }, body: file,
            signal: controller.signal, cache: 'no-store',
          });
          if (done) return;
          if (!response.ok) {
            throw new Error(response.status === 503
              ? 'DeepSeek is unavailable. Turn off Use AI to check this message and pick the picture again.'
              : 'DeepSeek could not read the picture. Try again, or turn off Use AI to check this message and pick the picture again.');
          }
          const result: unknown = await response.json();
          if (done) return;
          if (!result || typeof result !== 'object' || !('text' in result) || typeof result.text !== 'string' || result.text.length > 64 * 1024) {
            throw new Error('DeepSeek could not read the picture. Turn off Use AI to check this message and pick the picture again.');
          }
          if (!result.text.trim()) throw new Error('No readable text was found. Try a clearer screenshot or paste the message text.');
          finish(undefined, result.text);
          return;
        }

        // Owning this runner lets cancellation stop Tesseract even while its worker is initializing.
        worker = new Worker(new URL('./ocr.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = ({ data }: MessageEvent<OcrResponse>) => {
          if (done) return;
          if (data.type === 'progress') {
            const percent = data.progress.percent === undefined ? undefined : Math.floor(data.progress.percent / 10) * 10;
            const key = `${data.progress.stage}:${percent}`;
            if (key !== lastProgress) {
              lastProgress = key;
              onProgress?.({ stage: data.progress.stage, percent });
            }
          } else if (data.type === 'error') {
            finish(new Error(data.message));
          } else if (data.type === 'success') {
            if (!data.text.trim()) finish(new Error('No readable text was found. Try a clearer screenshot or paste the message text.'));
            else finish(undefined, data.text);
          }
        };
        worker.onerror = (event) => {
          event.preventDefault();
          finish(new Error('ScamLens could not start reading the picture. Refresh the page and try again, or paste the message.'));
        };
        worker.onmessageerror = () => finish(new Error('The screenshot could not be read. Try again or paste the message text.'));

        const base = new URL(import.meta.env.BASE_URL, document.baseURI);
        const assets = {
          workerPath: new URL('ocr/worker.min.js', base).href,
          corePath: new URL('ocr/core', base).href,
          langPath: new URL('ocr/lang', base).href,
        };
        worker.postMessage({ file, assets } satisfies OcrRequest);
      } catch (error) {
        finish(error instanceof Error ? error : new Error('The screenshot could not be read. Choose another image or paste the text.'));
      }
    })();
  });
}
