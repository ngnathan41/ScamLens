// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { extractScreenshot } from './lib/ocr';

vi.mock('./lib/ocr', () => ({ extractScreenshot: vi.fn() }));

let container: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;
const nextStep = 'Contact the organization using a method you already trust.';
const cloudResult = { warnings: [], nextStep };

function text() { return container.textContent!; }
function messageInput() { return container.querySelector('textarea')!; }
function checkbox() { return container.querySelector<HTMLInputElement>('#cloud-analysis')!; }
function button(label: string) {
  const found = [...container.querySelectorAll('button')].find((item) => item.textContent?.trim() === label);
  if (!found) throw new Error(`Missing button: ${label}`);
  return found;
}
async function enter(value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(messageInput(), value);
    messageInput().dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function click(element: HTMLElement) { await act(async () => element.click()); }
async function check() {
  await act(async () => {
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(<App />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe('analysis workflow', () => {
  it('defaults to local checks and invalidates results on input or consent changes', async () => {
    expect(checkbox().checked).toBe(false);
    await enter('Send your password immediately.');
    await check();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(text()).toContain('Analysis source: limited local rules.');
    await enter('Dinner at six.');
    expect(container.querySelector('.results')).toBeNull();
    await check();
    await click(checkbox());
    expect(container.querySelector('.results')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('clears a checked example and returns focus so the next message can be typed', async () => {
    expect(button('Check message').disabled).toBe(true);
    await enter('  \n  ');
    expect(button('Check message').disabled).toBe(true);
    await click(button('Urgent account request'));
    await click(button('Check message'));
    expect(container.querySelectorAll('.warning-card')).toHaveLength(3);
    button('Clear').focus();
    await click(button('Clear'));
    expect(document.activeElement).toBe(messageInput());
    expect(messageInput().value).toBe('');
    expect(container.querySelector('.results')).toBeNull();
    expect(button('Check message').disabled).toBe(true);
    await enter('Dinner is at 6 tonight.');
    await click(button('Check message'));
    expect(text()).toContain('No warning signs matched our current rules');
    expect(text()).toContain('not prove the message is safe');
    await click(button('Urgent account request'));
    expect(container.querySelector('.results')).toBeNull();
  });

  it.each(['failure', 'cancellation'])('preserves the checked draft on OCR %s', async (outcome) => {
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:fixture') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    let reject!: (error: Error) => void;
    let signal: AbortSignal | undefined;
    vi.mocked(extractScreenshot).mockImplementation((_file, options) => {
      signal = options?.signal;
      options?.onValidated?.();
      return new Promise((_resolve, fail) => { reject = fail; });
    });
    await enter('Dinner is at 6 tonight.');
    await check();
    await act(async () => {
      const input = container.querySelector<HTMLInputElement>('#screenshot')!;
      Object.defineProperty(input, 'files', { configurable: true, value: [new File(['image'], 'message.png', { type: 'image/png' })] });
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    if (outcome === 'cancellation') {
      await click(button('Cancel screenshot reading'));
      expect(signal?.aborted).toBe(true);
    }
    await act(async () => reject(new Error('No readable text was found.')));
    expect(messageInput().value).toBe('Dinner is at 6 tonight.');
    expect(document.activeElement).toBe(messageInput());
    expect(container.querySelector('.highlighted-message')?.textContent).toBe(messageInput().value);
    expect(container.querySelector('.screenshot-preview')).toBeNull();
    expect(Boolean(container.querySelector('.ocr-error'))).toBe(outcome === 'failure');
  });

  it('sends corrected OCR text only after explicit consent and Check', async () => {
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:fixture') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    vi.mocked(extractScreenshot).mockImplementation(async (_file, options) => {
      options?.onValidated?.();
      return 'Send your passw0rd.';
    });
    await click(checkbox());
    await act(async () => {
      const input = container.querySelector<HTMLInputElement>('#screenshot')!;
      Object.defineProperty(input, 'files', { configurable: true, value: [new File(['image'], 'message.png', { type: 'image/png' })] });
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(messageInput().value).toBe('Send your passw0rd.');
    expect(fetchMock).not.toHaveBeenCalled();
    await enter('Send your password.');
    fetchMock.mockResolvedValue(new Response(JSON.stringify(cloudResult)));
    await check();
    expect(fetchMock.mock.calls[0][1].body).toBe(JSON.stringify({ message: 'Send your password.' }));
    expect(text()).toContain('Analysis source: DeepSeek cloud AI.');
    expect(text()).toContain('No warning signs were identified in this analysis.');
    expect(text()).toContain(nextStep);
    expect(text()).toContain('not prove the message is safe');
  });

  it('shows validated cloud evidence in existing highlights and warning cards', async () => {
    await enter('Please send money.');
    await click(checkbox());
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ nextStep, warnings: [{ type: 'payment', title: 'Payment requested', explanation: 'Verify who is asking before paying.', matchedText: 'send money', start: 7, end: 17 }] })));
    await check();
    expect(container.querySelector('mark')?.textContent).toBe('send money');
    expect(text()).toContain('Payment requested');
    expect(text()).toContain(nextStep);
  });

  it('labels local fallback after a server failure without exposing its body', async () => {
    await enter('Send your password.');
    await click(checkbox());
    fetchMock.mockResolvedValue(new Response('private provider details', { status: 503 }));
    await check();
    expect(text()).toContain('DeepSeek could not check your message. ScamLens checked for common warning signs on this device.');
    expect(text()).toContain('Analysis source: limited local rules.');
    expect(text()).toContain('Request for private information');
    expect(text()).not.toContain('private provider details');
  });

  it.each(['local', 'cloud fallback'])('shows exact passcode evidence and credential advice with %s analysis', async (source) => {
    const message = '  🔎\nSend your One-TiMe PaSsCoDe.  ';
    await enter(message);
    if (source === 'cloud fallback') {
      await click(checkbox());
      fetchMock.mockResolvedValue(new Response('unavailable', { status: 503 }));
    }
    await check();
    expect(fetchMock).toHaveBeenCalledTimes(source === 'cloud fallback' ? 1 : 0);
    expect(text()).toContain('Analysis source: limited local rules.');
    expect(container.querySelector('.highlighted-message')?.textContent).toBe(message);
    expect(container.querySelectorAll('mark')).toHaveLength(1);
    expect(container.querySelector('mark')?.textContent).toBe('One-TiMe PaSsCoDe');
    expect(container.querySelector('.warning-match')?.textContent).toBe('From the message “One-TiMe PaSsCoDe”');
    expect(container.querySelector('.next-step > p')?.textContent).toContain('Do not share passwords, sign-in codes');
    if (source === 'cloud fallback') {
      expect(container.querySelector('.fallback-notice')?.textContent).toContain('ScamLens checked for common warning signs on this device.');
    }
  });

  it.each(['Cancel analysis and keep message', 'Clear'])('ignores late cloud replies after %s and does not run fallback', async (label) => {
    await enter('Send your password.');
    await click(checkbox());
    let resolve!: (value: Response) => void;
    fetchMock.mockImplementation(() => new Promise<Response>((done) => { resolve = done; }));
    await check();
    expect(messageInput().disabled).toBe(true);
    expect(document.activeElement).toBe(button('Cancel analysis and keep message'));
    const requestSignal = fetchMock.mock.calls[0][1].signal as AbortSignal;
    await click(button(label));
    expect(requestSignal.aborted).toBe(true);
    expect(messageInput().value).toBe(label === 'Clear' ? '' : 'Send your password.');
    expect(document.activeElement).toBe(messageInput());
    await act(async () => resolve(new Response(JSON.stringify(cloudResult))));
    expect(container.querySelector('.results')).toBeNull();
    expect(messageInput().disabled).toBe(false);
  });

  it('keeps long messages intact and uses explicit local fallback without a fetch', async () => {
    const message = 'a'.repeat(8001) + ' password';
    await enter(message);
    await click(checkbox());
    await check();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(messageInput().value).toBe(message);
    expect(text()).toContain('8,000 characters');
    expect(text()).toContain('full message');
    expect(container.querySelector('mark')?.textContent).toBe('password');
  });

  it('does not replace a retry result with the cancelled request reply', async () => {
    await enter('Send your password.');
    await click(checkbox());
    let resolveOld!: (value: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((done) => { resolveOld = done; }))
      .mockResolvedValueOnce(new Response(JSON.stringify(cloudResult)));
    await check();
    await click(button('Cancel analysis and keep message'));
    await enter('Dinner at six.');
    await check();
    expect(container.querySelector('.highlighted-message')?.textContent).toBe('Dinner at six.');
    await act(async () => resolveOld(new Response(JSON.stringify(cloudResult))));
    expect(container.querySelector('.highlighted-message')?.textContent).toBe('Dinner at six.');
    expect(text()).toContain('Analysis source: DeepSeek cloud AI.');
  });
});


it('shows tailored local advice and optional recovery help without a cloud request', async () => {
  await enter('Install AnyDesk so I can fix your computer.');
  await check();
  expect(text()).toContain('Someone may want to control your phone or computer');
  expect(container.querySelector('.next-step > p')?.textContent).toContain('Do not install apps');
  const details = container.querySelector('details')!;
  expect(details.open).toBe(false);
  expect(details.querySelector('summary')?.textContent).toContain('Already paid');
  expect(details.textContent).toContain('Recovery is not guaranteed');
  expect(details.querySelector('a')?.href).toBe('https://www.identitytheft.gov/');
  expect(fetchMock).not.toHaveBeenCalled();
});

it('renders normalized server extortion evidence through the cloud client without fallback', async () => {
  // @ts-expect-error The native Node server module is JavaScript without TS declarations.
  const { normalizeAnalysis } = await import('../server/deepseek/analyze.mjs');
  const message = 'Pay me or I will expose your photos.';
  const normalized = normalizeAnalysis({ warnings: [{ category: 'extortion', quote: message, occurrence: 0, explanation: 'The sender uses a threat of exposure to demand payment.' }], nextAction: 'extortion_support' }, message);
  fetchMock.mockResolvedValue(new Response(JSON.stringify(normalized)));
  await enter(message);
  await click(checkbox());
  await check();
  expect(text()).toContain('Analysis source: DeepSeek cloud AI.');
  expect(container.querySelector('mark')?.textContent).toBe(message);
  expect(text()).toContain('Threats used to demand action');
  expect(container.querySelector('.next-step > p')?.textContent).toContain('not intimate images');
  expect(text()).not.toContain('Limited local checks were used');
});
