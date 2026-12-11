import { describe, expect, it, vi } from 'vitest';
import { extractWithDeepSeek } from './ocr.mjs';

const result = (text = 'Send your password.') => ({
  object: 'ocr.result', purpose: 'text_recognition', page_count: 1,
  pages: [{ index: 0, text, finish_reason: 'stop' }],
});
const image = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

describe('DeepSeek OCR provider', () => {
  it('uploads a named image and purpose with a server-only key, strips layout markers, and preserves text', async () => {
    const providerFetch = vi.fn(async () => Response.json(result('<｜ref｜>Send your password.<｜/ref｜><｜box｜>[[0, 0, 1000, 1000]]<｜/box｜>\nNext line.')));
    const controller = new AbortController();
    await expect(extractWithDeepSeek(image, 'image/png', { apiKey: 'fake-key', providerFetch, signal: controller.signal }))
      .resolves.toEqual({ text: 'Send your password.\nNext line.' });
    const [url, options] = providerFetch.mock.calls[0];
    expect(url).toBe('https://api.deepseek.com/v1/tools/ocr');
    expect(options.headers).toEqual({ Authorization: 'Bearer fake-key' });
    expect(options.redirect).toBe('error');
    expect(options.signal).toBe(controller.signal);
    expect([...options.body.keys()]).toEqual(['purpose', 'file']);
    expect(options.body.get('purpose')).toBe('text_recognition');
    const file = options.body.get('file');
    expect(file.name).toBe('screenshot.png');
    expect(file.type).toBe('image/png');
    expect(Buffer.from(await file.arrayBuffer())).toEqual(image);
    expect(providerFetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    { error: { message: 'provider failure' } },
    { ...result(), pages: [{ index: 0, text: 'partial', finish_reason: 'length' }] },
    { ...result(), page_count: 2 },
    { ...result(), pages: [] },
    result(' \n'),
    result('<|ref|><|/ref|><|box|>[[1,2,3,4]]<|/box|>'),
    { ...result(), pages: [{ index: 0, text: 123, finish_reason: 'stop' }] },
  ])('rejects empty, partial, or invalid results', async (body) => {
    await expect(extractWithDeepSeek(image, 'image/png', { apiKey: 'fake', providerFetch: async () => Response.json(body) })).rejects.toThrow();
  });

  it('bounds provider output and cancels an oversized stream', async () => {
    const cancel = vi.fn();
    const body = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(65 * 1024)); }, cancel });
    await expect(extractWithDeepSeek(image, 'image/png', { apiKey: 'fake', providerFetch: async () => new Response(body) })).rejects.toThrow('too large');
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('does not retry provider errors', async () => {
    const providerFetch = vi.fn(async () => new Response('private provider error', { status: 402 }));
    await expect(extractWithDeepSeek(image, 'image/png', { apiKey: 'fake', providerFetch })).rejects.toThrow('request failed');
    expect(providerFetch).toHaveBeenCalledOnce();
  });
});
