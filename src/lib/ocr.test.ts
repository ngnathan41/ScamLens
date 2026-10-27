import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { extractScreenshot } from './ocr';
import type { OcrRequest, OcrResponse } from './ocrTypes';

class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage: ((event: MessageEvent<OcrResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  terminate = vi.fn();
  postMessage = vi.fn<(request: OcrRequest) => void>();
  constructor() { FakeWorker.instances.push(this); }
  send(data: OcrResponse) { this.onmessage?.({ data } as MessageEvent<OcrResponse>); }
}

const screenshot = (type = 'image/png', size = 16) => new File([new Uint8Array(size)], 'screenshot', { type });
const bitmap = (width = 800, height = 600) => ({ width, height, close: vi.fn() }) as unknown as ImageBitmap;
let decode: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  FakeWorker.instances = [];
  decode = vi.fn().mockResolvedValue(bitmap());
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('createImageBitmap', decode);
  vi.stubGlobal('document', { baseURI: 'https://scamlens.test/project/index.html' });
  vi.stubEnv('BASE_URL', '/project/');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function runner() {
  await vi.waitFor(() => expect(FakeWorker.instances).toHaveLength(1));
  return FakeWorker.instances[0];
}

describe('extractScreenshot', () => {
  it.each(['image/png', 'image/jpeg', 'image/webp'])('validates %s before starting recognition and preserves raw output', async (type) => {
    const onValidated = vi.fn();
    const pending = extractScreenshot(screenshot(type), { onValidated });
    expect(onValidated).not.toHaveBeenCalled();
    const worker = await runner();
    expect(onValidated).toHaveBeenCalledTimes(1);
    expect(decode).toHaveBeenCalledTimes(1);
    worker.send({ type: 'success', text: '  URGENT: password\n' });
    await expect(pending).resolves.toBe('  URGENT: password\n');
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['image/svg+xml', 16, 'PNG, JPEG, or WebP'],
    ['image/gif', 16, 'PNG, JPEG, or WebP'],
    ['application/pdf', 16, 'PNG, JPEG, or WebP'],
    ['image/png', 0, 'empty'],
    ['image/png', 10 * 1024 * 1024 + 1, '10 MiB'],
  ])('rejects unsupported or oversized input before accepting it (%s, %i bytes)', async (type, size, reason) => {
    const onValidated = vi.fn();
    await expect(extractScreenshot(screenshot(type, size), { onValidated })).rejects.toThrow(reason);
    expect(onValidated).not.toHaveBeenCalled();
    expect(decode).not.toHaveBeenCalled();
    expect(FakeWorker.instances).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects a corrupt image before accepting it', async () => {
    decode.mockRejectedValue(new Error('decode failed'));
    const onValidated = vi.fn();
    await expect(extractScreenshot(screenshot(), { onValidated })).rejects.toThrow('could not be opened');
    expect(onValidated).not.toHaveBeenCalled();
    expect(FakeWorker.instances).toHaveLength(0);
  });

  it('closes decoded images and rejects excess dimensions before accepting', async () => {
    const image = bitmap(4001, 4000);
    decode.mockResolvedValue(image);
    const onValidated = vi.fn();
    await expect(extractScreenshot(screenshot(), { onValidated })).rejects.toThrow('16 million pixels');
    expect(image.close).toHaveBeenCalledTimes(1);
    expect(onValidated).not.toHaveBeenCalled();
  });

  it.each(['/project/', './'])('passes absolute app-origin asset URLs under base %s', async (base) => {
    vi.stubEnv('BASE_URL', base);
    const pending = extractScreenshot(screenshot());
    const worker = await runner();
    expect(worker.postMessage.mock.calls[0][0].assets).toEqual({
      workerPath: 'https://scamlens.test/project/ocr/worker.min.js',
      corePath: 'https://scamlens.test/project/ocr/core',
      langPath: 'https://scamlens.test/project/ocr/lang',
    });
    worker.send({ type: 'success', text: 'Message' });
    await pending;
  });

  it('rejects blank recognition instead of treating it as a checkable message', async () => {
    const pending = extractScreenshot(screenshot());
    const worker = await runner();
    worker.send({ type: 'success', text: ' \n\t' });
    await expect(pending).rejects.toThrow('No readable text');
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it('surfaces engine errors and terminates the runner even if engine initialization never resolves', async () => {
    const pending = extractScreenshot(screenshot());
    const worker = await runner();
    worker.send({ type: 'error', message: 'Text recognition failed. Try again.' });
    await expect(pending).rejects.toThrow('Text recognition failed');
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it('handles runner loading failures', async () => {
    const pending = extractScreenshot(screenshot());
    const worker = await runner();
    const preventDefault = vi.fn();
    worker.onerror?.({ preventDefault } as unknown as ErrorEvent);
    await expect(pending).rejects.toThrow('could not start');
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('cancels before validation starts when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(extractScreenshot(screenshot(), { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(decode).not.toHaveBeenCalled();
  });

  it('closes a late decode after cancellation without accepting input or starting a worker', async () => {
    let resolveDecode!: (image: ImageBitmap) => void;
    decode.mockReturnValue(new Promise<ImageBitmap>((resolve) => { resolveDecode = resolve; }));
    const controller = new AbortController();
    const onValidated = vi.fn();
    const pending = extractScreenshot(screenshot(), { signal: controller.signal, onValidated });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    const image = bitmap();
    resolveDecode(image);
    await vi.advanceTimersByTimeAsync(0);
    expect(image.close).toHaveBeenCalledOnce();
    expect(onValidated).not.toHaveBeenCalled();
    expect(FakeWorker.instances).toHaveLength(0);
  });

  it('permits cancellation in onValidated before worker construction', async () => {
    const controller = new AbortController();
    await expect(extractScreenshot(screenshot(), {
      signal: controller.signal,
      onValidated: () => controller.abort(),
    })).rejects.toMatchObject({ name: 'AbortError' });
    expect(FakeWorker.instances).toHaveLength(0);
  });

  it('suppresses late progress, success, and errors after cancellation', async () => {
    const controller = new AbortController();
    const onProgress = vi.fn();
    const pending = extractScreenshot(screenshot(), { signal: controller.signal, onProgress });
    const worker = await runner();
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    worker.send({ type: 'progress', progress: { stage: 'Reading screenshot text', percent: 50 } });
    worker.send({ type: 'success', text: 'Old text' });
    worker.send({ type: 'error', message: 'Old failure' });
    expect(onProgress).not.toHaveBeenCalled();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('times out a stuck initialization and ignores late results', async () => {
    const onProgress = vi.fn();
    const pending = extractScreenshot(screenshot(), { onProgress });
    const rejection = expect(pending).rejects.toThrow('took too long');
    const worker = await runner();
    await vi.advanceTimersByTimeAsync(90_000);
    await rejection;
    worker.send({ type: 'progress', progress: { stage: 'Late initialization', percent: 100 } });
    worker.send({ type: 'success', text: 'Too late' });
    expect(onProgress).not.toHaveBeenCalled();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('includes decoding in the total timeout', async () => {
    decode.mockReturnValue(new Promise(() => {}));
    const onValidated = vi.fn();
    const pending = extractScreenshot(screenshot(), { onValidated });
    const rejection = expect(pending).rejects.toThrow('took too long');
    await vi.advanceTimersByTimeAsync(90_000);
    await rejection;
    expect(onValidated).not.toHaveBeenCalled();
    expect(FakeWorker.instances).toHaveLength(0);
  });

  it('announces progress by stage and ten-percent steps, then stops on success', async () => {
    const onProgress = vi.fn();
    const pending = extractScreenshot(screenshot(), { onProgress });
    const worker = await runner();
    for (const percent of [1, 5, 12, 19, 20]) {
      worker.send({ type: 'progress', progress: { stage: 'Reading screenshot text', percent } });
    }
    expect(onProgress.mock.calls.map(([progress]) => progress.percent)).toEqual([0, 10, 20]);
    worker.send({ type: 'success', text: 'Message' });
    await pending;
    worker.send({ type: 'progress', progress: { stage: 'Late progress', percent: 100 } });
    expect(onProgress).toHaveBeenCalledTimes(3);
  });
});
