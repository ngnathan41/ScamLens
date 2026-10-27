import { createWorker } from 'tesseract.js';
import type { OcrRequest, OcrResponse } from '../lib/ocrTypes';

function send(message: OcrResponse) {
  self.postMessage(message);
}

const stages: Record<string, string> = {
  'loading tesseract core': 'Loading text recognition engine',
  'initializing tesseract': 'Starting text recognition engine',
  'loading language traineddata': 'Loading English language data',
  'initializing api': 'Preparing English text recognition',
  'recognizing text': 'Reading screenshot text',
};

self.onmessage = async ({ data: { file, assets } }: MessageEvent<OcrRequest>) => {
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
  try {
    worker = await createWorker('eng', 1, {
      ...assets,
      workerBlobURL: false,
      cacheMethod: 'none',
      logger: ({ status, progress }) => send({
        type: 'progress',
        progress: { stage: stages[status] ?? 'Preparing screenshot recognition', percent: Math.round(Math.max(0, Math.min(1, progress)) * 100) },
      }),
      errorHandler: () => send({ type: 'error', message: 'Text recognition failed. Reload the app and try a clearer screenshot, or paste the text.' }),
    });
    const { data: { text } } = await worker.recognize(file);
    send({ type: 'success', text });
  } catch {
    send({ type: 'error', message: 'Text recognition failed. Reload the app and try a clearer screenshot, or paste the text.' });
  } finally {
    await worker?.terminate();
  }
};
