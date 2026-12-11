import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyzeWithCloud } from './cloudAnalysis';

const message = '  🔎 Send your password.';
const result = {
  warnings: [{ type: 'credentials', title: 'Sensitive information requested', explanation: 'This asks for a password.', matchedText: 'password', start: message.indexOf('password'), end: message.indexOf('password') + 8 }],
  nextStep: 'Contact the organization using a method you already trust.',
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('analyzeWithCloud', () => {
  it('sends raw corrected text only and validates exact UTF-16 evidence', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(result)));
    vi.stubGlobal('fetch', fetch);
    await expect(analyzeWithCloud(message, new AbortController().signal)).resolves.toEqual(result);
    expect(fetch.mock.calls[0][0]).toBe('/api/analyze');
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: 'POST', body: JSON.stringify({ message }), cache: 'no-store', headers: { 'Content-Type': 'application/json' } });
  });

  it.each([
    { ...result, warnings: [{ ...result.warnings[0], start: 0 }] },
    { ...result, warnings: [{ ...result.warnings[0], type: 'safe' }] },
    { ...result, warnings: [{ ...result.warnings[0], matchedText: '' }] },
    { ...result, nextStep: '' },
    { warnings: 'none' },
  ])('rejects malformed response data without exposing it', async (data) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(data))));
    await expect(analyzeWithCloud(message, new AbortController().signal)).rejects.toThrow('ScamLens checked for common warning signs on this device');
  });

  it('does not send an overlong message or silently truncate it', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(analyzeWithCloud('a'.repeat(8001), new AbortController().signal)).rejects.toThrow('full message');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not send a request cancelled before starting', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const controller = new AbortController();
    controller.abort();
    await expect(analyzeWithCloud(message, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('cancels immediately even if a response ignores abort', async () => {
    const fetch = vi.fn().mockImplementation(() => new Promise(() => {}));
    vi.stubGlobal('fetch', fetch);
    const controller = new AbortController();
    const pending = analyzeWithCloud(message, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it('bounds response body reading with the same 25-second timeout', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: () => new Promise(() => {}) });
    vi.stubGlobal('fetch', fetch);
    const pending = analyzeWithCloud(message, new AbortController().signal);
    const assertion = expect(pending).rejects.toThrow('took too long');
    await vi.advanceTimersByTimeAsync(25_000);
    await assertion;
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it('never exposes raw provider/server error bodies', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('private-key-or-message', { status: 500 })));
    await expect(analyzeWithCloud(message, new AbortController().signal)).rejects.toThrow('DeepSeek could not check your message.');
  });
});


it.each(['remote_access', 'upfront_fee', 'fake_check', 'investment', 'secrecy'])('accepts validated %s evidence from the expanded server contract', async (type) => {
  const expanded = { ...result, warnings: [{ ...result.warnings[0], type }] };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(expanded))));
  await expect(analyzeWithCloud(message, new AbortController().signal)).resolves.toEqual(expanded);
});
