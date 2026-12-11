import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { extractScreenshot } from './extractScreenshot';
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
    const pending = extractScreenshot(screenshot(type));
    expect(FakeWorker.instances).toHaveLength(0);
    const worker = await runner();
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
    ['image/png', 10 * 1024 * 1024 + 1, 'too large'],
  ])('rejects unsupported or oversized input before accepting it (%s, %i bytes)', async (type, size, reason) => {
    await expect(extractScreenshot(screenshot(type, size))).rejects.toThrow(reason);
    expect(decode).not.toHaveBeenCalled();
    expect(FakeWorker.instances).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects a corrupt image before accepting it', async () => {
    decode.mockRejectedValue(new Error('decode failed'));
    await expect(extractScreenshot(screenshot())).rejects.toThrow('could not be opened');
    expect(FakeWorker.instances).toHaveLength(0);
  });

  it('closes decoded images and rejects excess dimensions before accepting', async () => {
    const image = bitmap(4001, 4000);
    decode.mockResolvedValue(image);
    await expect(extractScreenshot(screenshot())).rejects.toThrow('Try cropping it');
    expect(FakeWorker.instances).toHaveLength(0);
    expect(image.close).toHaveBeenCalledTimes(1);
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
    const pending = extractScreenshot(screenshot(), { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    const image = bitmap();
    resolveDecode(image);
    await vi.advanceTimersByTimeAsync(0);
    expect(image.close).toHaveBeenCalledOnce();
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
    const pending = extractScreenshot(screenshot());
    const rejection = expect(pending).rejects.toThrow('took too long');
    await vi.advanceTimersByTimeAsync(90_000);
    await rejection;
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


describe('cloud OCR extraction', () => {
  it('validates before uploading and returns editable text without starting the local reader', async () => {
    const file = screenshot();
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ text: 'Review this text.' }));
    vi.stubGlobal('fetch', fetchMock);
    const onProgress = vi.fn();
    await expect(extractScreenshot(file, { engine: 'deepseek', onProgress })).resolves.toBe('Review this text.');
    expect(fetchMock).toHaveBeenCalledWith('/api/ocr', expect.objectContaining({ method: 'POST', body: file, headers: { 'Content-Type': 'image/png' } }));
    expect(onProgress).toHaveBeenCalledWith({ stage: 'DeepSeek is reading your screenshot' });
    expect(FakeWorker.instances).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('never uploads an invalid file', async () => {
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
    await expect(extractScreenshot(screenshot('image/svg+xml'), { engine: 'deepseek' })).rejects.toThrow('PNG');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([{}, { text: 3 }, { text: ' ' }, { text: 'a'.repeat(65537) }])('rejects unusable output', async (body) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(body)));
    await expect(extractScreenshot(screenshot(), { engine: 'deepseek' })).rejects.toThrow();
  });

  it.each([503, 429, 502, 504])('offers turning off AI on HTTP %i without falling back automatically', async (status) => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('private error', { status }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(extractScreenshot(screenshot(), { engine: 'deepseek' })).rejects.toThrow(/turn off Use AI to check this message/i);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(FakeWorker.instances).toHaveLength(0);
  });

  it.each(['cancel', 'timeout'])('aborts a cloud request on %s and ignores its late reply', async (action) => {
    let resolveFetch!: (response: Response) => void;
    const fetchMock = vi.fn().mockImplementation(() => new Promise<Response>((resolve) => { resolveFetch = resolve; }));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    const pending = extractScreenshot(screenshot(), { engine: 'deepseek', signal: controller.signal });
    const rejected = expect(pending).rejects.toThrow(action === 'cancel' ? 'cancelled' : 'took too long');
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    if (action === 'cancel') controller.abort();
    else await vi.advanceTimersByTimeAsync(90_000);
    await rejected;
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    resolveFetch(Response.json({ text: 'late reply' }));
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
