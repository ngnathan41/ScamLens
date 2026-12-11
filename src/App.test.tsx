// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { extractScreenshot } from './ocr/extractScreenshot';

vi.mock('./ocr/extractScreenshot', () => ({ extractScreenshot: vi.fn() }));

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
    const steps = Array.from(container.querySelectorAll('.checklist-step'));
    expect(steps.map((step) => step.getAttribute('aria-labelledby'))).toEqual([
      'message-heading',
      'warnings-heading',
      'advice-heading',
    ]);
    expect(steps[1].querySelector('.step-placeholder')).not.toBeNull();
    expect(steps[2].querySelector('.step-placeholder')).not.toBeNull();
    expect(checkbox().checked).toBe(false);
    await enter('Send your password immediately.');
    await check();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(text()).toContain('ScamLens checked for common warning signs on this device.');
    expect(steps[1].querySelector('.highlighted-message')).not.toBeNull();
    expect(steps[2].querySelector('.next-step')).not.toBeNull();
    await enter('Dinner at six.');
    expect(container.querySelector('.results')).toBeNull();
    expect(steps[2].querySelector('.next-step')).toBeNull();
    await check();
    await click(checkbox());
    expect(container.querySelector('.results')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('clears a checked example and returns focus so the next message can be typed', async () => {
    expect(button('Check message').disabled).toBe(false);
    await enter('  \n  ');
    expect(button('Check message').disabled).toBe(false);
    await click(button('“Act now” account message'));
    expect(document.activeElement).toBe(messageInput());
    await click(button('Check message'));
    expect(document.activeElement).toBe(container.querySelector('#results-heading'));
    expect(container.querySelectorAll('.warning-card')).toHaveLength(3);
    button('Clear message and results').focus();
    await click(button('Clear message and results'));
    expect(document.activeElement).toBe(messageInput());
    expect(messageInput().value).toBe('');
    expect(container.querySelector('.results')).toBeNull();
    expect(button('Check message').disabled).toBe(false);
    await enter('Dinner is at 6 tonight.');
    await click(button('Check message'));
    expect(text()).toContain('No warning signs found');
    expect(text()).toContain('A scam can slip through even when there are no warnings.');
    await click(button('“Act now” account message'));
    expect(container.querySelector('.results')).toBeNull();
  });

  it.each(['failure', 'cancellation'])('preserves the checked draft on OCR %s', async (outcome) => {
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:fixture') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    let reject!: (error: Error) => void;
    let signal: AbortSignal | undefined;
    vi.mocked(extractScreenshot).mockImplementation((_file, options) => {
      signal = options?.signal;
      return new Promise((_resolve, fail) => { reject = fail; });
    });
    await enter('Dinner is at 6 tonight.');
    await check();
    await act(async () => {
      const input = container.querySelector<HTMLInputElement>('#screenshot')!;
      Object.defineProperty(input, 'files', { configurable: true, value: [new File(['image'], 'message.png', { type: 'image/png' })] });
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(extractScreenshot).toHaveBeenCalledWith(expect.any(File), expect.objectContaining({ engine: 'local' }));
    if (outcome === 'cancellation') {
      await click(button('Stop reading screenshot'));
      expect(signal?.aborted).toBe(true);
    }
    await act(async () => reject(new Error('No readable text was found.')));
    expect(messageInput().value).toBe('Dinner is at 6 tonight.');
    expect(document.activeElement).toBe(outcome === 'failure' ? container.querySelector('#screenshot') : messageInput());
    expect(container.querySelector('.highlighted-message')?.textContent).toBe(messageInput().value);
    expect(container.querySelector('.screenshot-preview')).toBeNull();
    const input = container.querySelector('#screenshot')!;
    const error = container.querySelector('#screenshot-error')!;
    expect(error.getAttribute('role')).toBe('alert');
    expect(error.textContent).toBe(outcome === 'failure' ? 'No readable text was found.' : '');
    expect(input.getAttribute('aria-invalid')).toBe(outcome === 'failure' ? 'true' : null);
    expect(input.getAttribute('aria-describedby')?.includes(error.id)).toBe(outcome === 'failure');
  });

  it('sends corrected OCR text only after explicit consent and Check', async () => {
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:fixture') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    vi.mocked(extractScreenshot).mockResolvedValue('Send your passw0rd.');
    await click(checkbox());
    await act(async () => {
      const input = container.querySelector<HTMLInputElement>('#screenshot')!;
      Object.defineProperty(input, 'files', { configurable: true, value: [new File(['image'], 'message.png', { type: 'image/png' })] });
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(messageInput().value).toBe('Send your passw0rd.');
    expect(messageInput().rows).toBe(10);
    expect(document.activeElement).toBe(messageInput());
    expect(messageInput().getAttribute('aria-describedby')).toBe('screenshot-help privacy-note');
    expect(fetchMock).not.toHaveBeenCalled();
    await enter('Send your password.');
    fetchMock.mockResolvedValue(new Response(JSON.stringify(cloudResult)));
    await check();
    expect(document.activeElement).toBe(container.querySelector('#results-heading'));
    expect(fetchMock.mock.calls[0][1].body).toBe(JSON.stringify({ message: 'Send your password.' }));
    expect(text()).toContain('DeepSeek checked this message.');
    expect(text()).toContain('No warning signs found');
    expect(text()).toContain(nextStep);
    expect(text()).toContain('A scam can slip through even when there are no warnings.');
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
    expect(text()).toContain('DeepSeek could not check your message.');
    expect(text()).toContain('ScamLens checked for common warning signs on this device.');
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
    expect(text()).toContain('ScamLens checked for common warning signs on this device.');
    expect(container.querySelector('.highlighted-message')?.textContent).toBe(message);
    expect(container.querySelectorAll('mark')).toHaveLength(1);
    expect(container.querySelector('mark')?.textContent).toBe('One-TiMe PaSsCoDe');
    expect(container.querySelector('.warning-match')?.textContent).toBe('From the message “One-TiMe PaSsCoDe”');
    expect(container.querySelector('.next-step > p')?.textContent).toContain('Do not share passwords, sign-in codes');
    if (source === 'cloud fallback') {
      expect(container.querySelector('.fallback-notice')?.textContent).toContain('ScamLens checked for common warning signs on this device.');
    }
  });

  it.each(['Stop checking', 'Clear message and results'])('ignores late cloud replies after %s and does not run fallback', async (label) => {
    await enter('Send your password.');
    await click(checkbox());
    let resolve!: (value: Response) => void;
    fetchMock.mockImplementation(() => new Promise<Response>((done) => { resolve = done; }));
    await check();
    expect(messageInput().disabled).toBe(true);
    expect(document.activeElement).toBe(button('Stop checking'));
    const requestSignal = fetchMock.mock.calls[0][1].signal as AbortSignal;
    await click(button(label));
    expect(checkbox().checked).toBe(label === 'Stop checking');
    expect(requestSignal.aborted).toBe(true);
    expect(messageInput().value).toBe(label === 'Clear message and results' ? '' : 'Send your password.');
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
    await click(button('Stop checking'));
    await enter('Dinner at six.');
    await check();
    expect(container.querySelector('.highlighted-message')?.textContent).toBe('Dinner at six.');
    await act(async () => resolveOld(new Response(JSON.stringify(cloudResult))));
    expect(container.querySelector('.highlighted-message')?.textContent).toBe('Dinner at six.');
    expect(text()).toContain('DeepSeek checked this message.');
  });
});


it('shows tailored local advice and optional recovery help without a cloud request', async () => {
  await enter('Install AnyDesk so I can fix your computer.');
  await check();
  expect(text()).toContain('Someone may want to control your phone or computer');
  expect(container.querySelector('.next-step > p')?.textContent).toContain('Do not install apps');
  const details = container.querySelector<HTMLDetailsElement>('.next-step details')!;
  expect(details.open).toBe(false);
  expect(details.querySelector('summary')?.textContent).toContain('Already paid');
  expect(details.textContent).toContain('Ask if they can stop the payment or get your money back.');
  expect(details.querySelector('a')?.href).toBe('https://www.identitytheft.gov/');
  expect(fetchMock).not.toHaveBeenCalled();
});

it('renders a cloud warning outside the existing scam categories', async () => {
  // @ts-expect-error The native Node server module is JavaScript without TS declarations.
  const { normalizeAnalysis } = await import('../server/deepseek/analyze.mjs');
  const quote = 'I AM SCAMMING YOU';
  const message = `SCAM SCAM SCAM ${quote}`;
  const analysis = normalizeAnalysis({
    warnings: [{ category: 'other', quote, occurrence: 0, explanation: 'The sender says they are trying to scam you.' }],
    nextAction: 'verify_independently',
  }, message);
  fetchMock.mockResolvedValue(Response.json(analysis));
  await enter(message);
  await click(checkbox());
  await check();

  expect(text()).toContain('DeepSeek checked this message.');
  expect(container.querySelector('mark')?.textContent).toBe(quote);
  expect(text()).toContain('Other warning sign');
  expect(container.querySelector('.next-step > p')?.textContent).toContain('you already trust');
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
  expect(text()).toContain('DeepSeek checked this message.');
  expect(container.querySelector('mark')?.textContent).toBe(message);
  expect(text()).toContain('Threats used to demand action');
  expect(container.querySelector('.next-step > p')?.textContent).toContain('not intimate images');
  expect(text()).not.toContain('ScamLens checked for common warning signs on this device.');
});


it('uses the shared AI checkbox to choose cloud OCR and waits for file selection', async () => {
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:fixture') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  expect(checkbox().checked).toBe(false);
  expect(checkbox().labels?.[0].textContent?.trim()).toBe('Use AI to check this message');
  await click(checkbox());
  expect(text()).toContain('sends the whole picture to DeepSeek');
  expect(fetchMock).not.toHaveBeenCalled();
  expect(extractScreenshot).not.toHaveBeenCalled();
  let finish!: (text: string) => void;
  vi.mocked(extractScreenshot).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  const file = new File(['image'], 'message.png', { type: 'image/png' });
  await act(async () => {
    const input = container.querySelector<HTMLInputElement>('#screenshot')!;
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(checkbox().disabled).toBe(true);
  expect(extractScreenshot).toHaveBeenCalledWith(file, expect.objectContaining({ engine: 'deepseek' }));
  await act(async () => finish('Send your password.'));
  expect(messageInput().value).toBe('Send your password.');
  expect(checkbox().disabled).toBe(false);
  expect(document.activeElement).toBe(messageInput());
  expect(checkbox().checked).toBe(true);
  expect(container.querySelector('.results')).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});


it('explains empty and whitespace submissions, focuses the input, and clears errors on editing', async () => {
  await click(checkbox());
  expect(messageInput().getAttribute('aria-invalid')).toBeNull();
  expect(messageInput().required).toBe(true);
  for (const empty of ['', '  \n ']) {
    await enter(empty);
    await check();
    expect(messageInput().getAttribute('aria-invalid')).toBe('true');
    expect(messageInput().getAttribute('aria-describedby')).toContain('message-error');
    expect(container.querySelector('#message-error')?.textContent).toContain('Paste a message');
    expect(document.activeElement).toBe(messageInput());
    expect(container.querySelector('.results')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  }
  await enter('Dinner at six.');
  expect(messageInput().getAttribute('aria-invalid')).toBeNull();
  expect(container.querySelector('#message-error')?.textContent).toBe('');
  expect(messageInput().getAttribute('aria-describedby')).not.toContain('message-error');
});


it.each(['local', 'deepseek'])('preserves Unicode input and highlights original obfuscated evidence through %s analysis', async source => {
  const quote = 'pаssw0rd';
  const message = `👩🏽‍💻 e\u0301 🇺🇸 <script> & שלום Send your ${quote}.`;
  if (source === 'deepseek') {
    // @ts-expect-error Native JavaScript server module has no TS declarations.
    const { normalizeAnalysis } = await import('../server/deepseek/analyze.mjs');
    fetchMock.mockResolvedValue(Response.json(normalizeAnalysis({ warnings: [{ category: 'credentials', quote, occurrence: 0, explanation: 'This asks for account credentials.' }], nextAction: 'protect_credentials' }, message)));
    await click(checkbox());
  }
  await enter(message);
  await check();
  expect(messageInput().value).toBe(message);
  expect(container.querySelector('.highlighted-message')?.textContent).toBe(message);
  expect(container.querySelector('mark')?.textContent).toBe(quote);
  expect(container.querySelector('.warning-match bdi')?.textContent).toBe(quote);
  expect(container.querySelector('script')).toBeNull();
  expect(text()).toContain(source === 'local' ? 'ScamLens checked for common warning signs on this device.' : 'DeepSeek checked this message.');
});

it('shows directional controls visibly in results while preserving the editable source', async () => {
  const message = 'Send your pass\u202eword\u202c.';
  await enter(message);
  await check();
  expect(messageInput().value).toBe(message);
  expect(container.querySelector('.highlighted-message')?.textContent).toContain('pass[U+202E]word[U+202C]');
  expect(container.querySelector('.warning-match')?.textContent).toContain('pass[U+202E]word[U+202C]');
  expect(text()).toContain('hidden characters that can change the order of words');
});

it.each(['Clear message and results', 'Example with no warnings'])('returns to local processing after %s', async label => {
  await enter('First message');
  await click(checkbox());
  await click(button(label));
  expect(checkbox().checked).toBe(false);
  expect(text()).toContain('Use a screenshot');
  await enter('Second message');
  await check();
  expect(fetchMock).not.toHaveBeenCalled();
  expect(text()).toContain('on this device');
});

it('sizes screenshot review for blank lines and shrinks after clearing', async () => {
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:fixture') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  vi.mocked(extractScreenshot).mockResolvedValue('First' + '\r\n'.repeat(14) + 'Last');
  const input = container.querySelector<HTMLInputElement>('#screenshot')!;
  Object.defineProperty(input, 'files', { configurable: true, value: [new File(['image'], 'example.png', { type: 'image/png' })] });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(messageInput().rows).toBe(15);
  await enter('Line\n'.repeat(40));
  expect(messageInput().rows).toBe(24);
  await enter('One line');
  expect(messageInput().rows).toBe(10);
  await click(button('Clear screenshot and message'));
  expect(messageInput().rows).toBe(6);
});
