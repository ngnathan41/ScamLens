import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkerOptions } from 'tesseract.js';
import type { OcrRequest, OcrResponse } from './ocrTypes';

const { createWorker } = vi.hoisted(() => ({ createWorker: vi.fn() }));
vi.mock('tesseract.js', () => ({ createWorker }));

let scope: { postMessage: ReturnType<typeof vi.fn>; onmessage?: (event: MessageEvent<OcrRequest>) => Promise<void> };
const request: OcrRequest = {
  file: new File(['image'], 'message.png', { type: 'image/png' }),
  assets: {
    workerPath: 'https://scamlens.test/project/ocr/worker.min.js',
    corePath: 'https://scamlens.test/project/ocr/core',
    langPath: 'https://scamlens.test/project/ocr/lang',
  },
};

beforeEach(() => {
  vi.resetModules();
  createWorker.mockReset();
  scope = { postMessage: vi.fn<(message: OcrResponse) => void>() };
  vi.stubGlobal('self', scope);
});
afterEach(() => vi.unstubAllGlobals());

describe('OCR runner', () => {
  it('uses local engine assets with no persistent cache or blob worker and cleans up after recognizing', async () => {
    const worker = {
      recognize: vi.fn().mockResolvedValue({ data: { text: '  password\n' } }),
      terminate: vi.fn().mockResolvedValue(undefined),
    };
    createWorker.mockImplementation(async (_language: string, _engine: number, options: WorkerOptions) => {
      options.logger({ status: 'recognizing text', progress: 0.53, workerId: 'worker', jobId: 'job', userJobId: 'job' });
      return worker;
    });
    await import('./ocr.worker');
    await scope.onmessage!({ data: request } as MessageEvent<OcrRequest>);
    expect(createWorker).toHaveBeenCalledWith('eng', 1, expect.objectContaining({
      ...request.assets, cacheMethod: 'none', workerBlobURL: false,
    }));
    expect(worker.recognize).toHaveBeenCalledWith(request.file);
    expect(scope.postMessage).toHaveBeenCalledWith({
      type: 'progress', progress: { stage: 'Reading screenshot text', percent: 53 },
    });
    expect(scope.postMessage).toHaveBeenCalledWith({ type: 'success', text: '  password\n' });
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('reports rejected initialization without forwarding engine internals or content', async () => {
    createWorker.mockRejectedValue(new Error('private message content'));
    await import('./ocr.worker');
    await scope.onmessage!({ data: request } as MessageEvent<OcrRequest>);
    expect(scope.postMessage).toHaveBeenCalledWith({ type: 'error', message: expect.stringContaining('ScamLens could not read the picture') });
    expect(JSON.stringify(scope.postMessage.mock.calls)).not.toContain('private message content');
  });

  it('reports an initialization error even when Tesseract never settles its createWorker promise', async () => {
    createWorker.mockReturnValue(new Promise(() => {}));
    await import('./ocr.worker');
    void scope.onmessage!({ data: request } as MessageEvent<OcrRequest>);
    const options: WorkerOptions = createWorker.mock.calls[0][2];
    options.errorHandler(new Error('language model initialization failed'));
    expect(scope.postMessage).toHaveBeenCalledWith({ type: 'error', message: expect.stringContaining('ScamLens could not read the picture') });
  });

  it('terminates an initialized worker after a recognition failure', async () => {
    const worker = { recognize: vi.fn().mockRejectedValue(new Error('failed')), terminate: vi.fn().mockResolvedValue(undefined) };
    createWorker.mockResolvedValue(worker);
    await import('./ocr.worker');
    await scope.onmessage!({ data: request } as MessageEvent<OcrRequest>);
    expect(scope.postMessage).toHaveBeenCalledWith({ type: 'error', message: expect.any(String) });
    expect(worker.terminate).toHaveBeenCalledOnce();
  });
});
