import { createWorker } from 'tesseract.js';
import type { OcrRequest, OcrResponse } from './ocrTypes';

function send(message: OcrResponse) {
  self.postMessage(message);
}

const stages: Record<string, string> = {
  'loading tesseract core': 'Getting ready to read',
  'initializing tesseract': 'Starting the picture reader',
  'loading language traineddata': 'Loading English words',
  'initializing api': 'Getting ready to read English text',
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
        progress: { stage: stages[status] ?? 'Getting ready to read the screenshot', percent: Math.round(Math.max(0, Math.min(1, progress)) * 100) },
      }),
      errorHandler: () => send({ type: 'error', message: 'ScamLens could not read the picture. Refresh the page and try a clearer screenshot, or paste the message.' }),
    });
    const { data: { text } } = await worker.recognize(file);
    send({ type: 'success', text });
  } catch {
    send({ type: 'error', message: 'ScamLens could not read the picture. Refresh the page and try a clearer screenshot, or paste the message.' });
  } finally {
    await worker?.terminate();
  }
};
