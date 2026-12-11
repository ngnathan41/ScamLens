import { describe, expect, it, vi } from 'vitest';
import { analyzeWithDeepSeek, normalizeAnalysis } from './analyze.mjs';

const sample = (quote = 'password', occurrence = 0) => ({
  warnings: [{ category: 'credentials', quote, occurrence, explanation: 'The message asks for sensitive information.' }],
  nextAction: 'protect_credentials',
});
const envelope = (value) => ({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(value) }] }] });
const call = (providerFetch) => analyzeWithDeepSeek('Send password', { apiKey: 'fake-unit-key', providerFetch, signal: new AbortController().signal });

describe('DeepSeek result boundary', () => {
  it('derives exact UTF-16 offsets for a repeated quote after emoji', () => {
    const message = '🔎 password then password';
    const result = normalizeAnalysis(sample('password', 1), message);
    expect(result.warnings[0]).toMatchObject({ start: message.lastIndexOf('password'), end: message.length, matchedText: 'password', title: 'Request for private details or account access' });
    expect(result.nextStep).toContain('Do not share passwords');
  });
  it('allows zero warnings but returns reviewed advice', () => {
    expect(normalizeAnalysis({ warnings: [], nextAction: 'verify_independently' }, 'Hello')).toEqual({ warnings: [], nextStep: expect.stringContaining('already trust') });
  });
  it.each([
    ['missing quote', { quote: 'absent' }], ['blank quote', { quote: ' ' }],
    ['negative occurrence', { occurrence: -1 }], ['fractional occurrence', { occurrence: 0.5 }],
    ['missing occurrence', { occurrence: 5 }], ['unknown category', { category: 'constructor' }],
    ['long explanation', { explanation: 'a'.repeat(351) }], ['extra fields', { link: 'evil' }],
    ['blank explanation', { explanation: '' }], ['overlong quote', { quote: 'a'.repeat(501) }],
  ])('rejects %s', (_, change) => {
    const value = sample(); Object.assign(value.warnings[0], change);
    expect(() => normalizeAnalysis(value, 'password')).toThrow();
  });
  it('rejects invalid actions, extra root keys, excessive counts and duplicate findings', () => {
    expect(() => normalizeAnalysis({ ...sample(), nextAction: 'constructor' }, 'password')).toThrow();
    expect(() => normalizeAnalysis({ ...sample(), safe: true }, 'password')).toThrow();
    expect(() => normalizeAnalysis({ ...sample(), warnings: Array(6).fill(sample().warnings[0]) }, 'password')).toThrow();
    expect(() => normalizeAnalysis({ ...sample(), warnings: Array(2).fill(sample().warnings[0]) }, 'password')).toThrow();
  });
  it('sends bounded untrusted text to one fixed provider with schema and no tools', async () => {
    const providerFetch = vi.fn(async () => Response.json(envelope(sample())));
    await call(providerFetch);
    const [url, options] = providerFetch.mock.calls[0];
    expect(url).toBe('https://api.deepseek.com/responses');
    expect(options.redirect).toBe('error');
    expect(options.headers.Authorization).toBe('Bearer fake-unit-key');
    const body = JSON.parse(options.body);
    expect(body).toMatchObject({ model: 'deepseek-flash', reasoning: { effort: 'none' }, max_output_tokens: 1200, input: [{ role: 'user', content: 'Send password' }], text: { format: { type: 'json_schema' } } });
    expect(body).not.toHaveProperty('tools');
    expect(body.instructions).toContain('untrusted');
  });
  it.each([
    { ...envelope(sample()), status: 'incomplete' },
    { ...envelope(sample()), error: { message: 'private upstream details' } },
    { ...envelope(sample()), incomplete_details: { reason: 'max_output_tokens' } },
    { status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'No' }] }] },
    { status: 'completed', output: [{ type: 'function_call', arguments: '{}' }] },
    { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: 'not json' }] }] },
  ])('rejects incomplete/refused/malformed envelopes', async (value) => {
    await expect(call(async () => Response.json(value))).rejects.toThrow();
  });
  it('rejects oversized provider bodies and cancels the stream', async () => {
    const cancel = vi.fn();
    const body = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(65537)); }, cancel });
    await expect(call(async () => new Response(body))).rejects.toThrow('too large');
    expect(cancel).toHaveBeenCalled();
  });
  it('does not parse or expose provider HTTP error bodies', async () => {
    await expect(call(async () => new Response('fake-unit-key private message', { status: 401 }))).rejects.toThrow('Provider request failed.');
  });
});


describe('expanded cloud guidance', () => {
  it.each([
    ['remote_access', 'refuse_device_access', 'Do not install apps'],
    ['upfront_fee', 'verify_offer', 'Pause the payment'],
    ['investment', 'research_investment', 'agency that oversees investments'],
    ['secrecy', 'ask_trusted_person', 'someone you trust'],
  ])('normalizes %s with approved advice', (category, nextAction, advice) => {
    const result = normalizeAnalysis({ warnings: [{ category, quote: 'evidence', occurrence: 0, explanation: 'A specific reason for caution.' }], nextAction }, 'evidence');
    expect(result.warnings[0].type).toBe(category);
    expect(result.nextStep).toContain(advice);
  });
  it('instructs the model to distinguish requests from safety advice and avoid repetitive warnings', async () => {
    const providerFetch = vi.fn(async () => Response.json(envelope(sample())));
    await call(providerFetch);
    const body = JSON.parse(providerFetch.mock.calls[0][1].body);
    expect(body.instructions).toContain('A reminder never to share a code is not a request');
    expect(body.instructions).toContain('Combine repeated evidence');
    expect(body.instructions).toContain('specific harm');
    expect(body.instructions).toContain('Do not assume the recipient has already paid');
    expect(body.text.format.schema.properties.warnings.items.properties.category.enum).toEqual(expect.arrayContaining(['remote_access', 'upfront_fee', 'fake_check', 'investment', 'other']));
  });
});

it.each([
  ['extortion_support', 'extortion', 'Pay or I will expose you', 'Do not pay'],
  ['review_account_permissions', 'credentials', 'Approve this login', 'where you’re signed in'],
  ['review_wallet_permissions', 'credentials', 'Authorize wallet spending', 'can leave that permission in place'],
  ['confirm_payee_change', 'payment', 'Send rent to my new account', 'could reach the same sender'],
  ['confirm_payment_receipt', 'payment', 'Refund my overpayment', 'official refund'],
  ['decline_forwarding', 'payment', 'Forward the money', 'packages'],
  ['verify_purchase', 'payment', 'Pay this invoice', 'who placed and approved the order'],
  ['decline_collection', 'payment', 'Hand the cash to my courier', 'anyone the caller sends'],
  ['check_with_bank', 'fake_check', 'Deposit the check and send the difference', 'Contact your bank'],
  ['check_with_bank', 'fake_check', 'Deposit my cheque and return the balance', 'Contact your bank'],
])('maps %s to reviewed action text', (nextAction, category, quote, text) => {
  const warning = { category, quote, occurrence: 0, explanation: 'This is an unexpected request.' };
  expect(normalizeAnalysis({ warnings: [warning], nextAction }, quote).nextStep).toContain(text);
});

it.each(['check_with_bank', 'extortion_support', 'protect_credentials', 'verify_payment'])('uses generic advice without findings for %s', nextAction => {
  expect(normalizeAnalysis({ warnings: [], nextAction }, 'Lunch tomorrow?').nextStep).toContain('already trust');
});

it.each([
  ['check_with_bank', 'payment', 'Check your balance'],
  ['check_with_bank', 'fake_check', 'Send the difference'],
  ['extortion_support', 'credentials', 'Send a password'],
])('uses generic advice without supporting evidence for %s', (nextAction, category, quote) => {
  const warning = { category, quote, occurrence: 0, explanation: 'A reason for caution.' };
  const result = normalizeAnalysis({ warnings: [warning], nextAction }, quote);
  expect(result.nextStep).toContain('already trust');
  expect(result.warnings).toHaveLength(1);
});

it('constrains check, threat and permission interpretation in the provider contract', async () => {
  const providerFetch = vi.fn(async () => Response.json(envelope(sample())));
  await call(providerFetch);
  const body = JSON.parse(providerFetch.mock.calls[0][1].body);
  expect(body.instructions).toContain('explicitly requires a check');
  expect(body.instructions).toContain('Do not assert that a threat is fake');
  expect(body.instructions).toContain('Relationship warmth');
  expect(body.instructions).toContain('verification/CAPTCHA, update or recruitment');
  expect(body.text.format.schema.properties.warnings.items.properties.category.enum).toContain('extortion');
});

it.each([
  [402, { error: { code: 'insufficient_balance', message: 'fake-unit-key' } }, 'http_error', 'Provider request failed.'],
  [200, envelope(sample('missing quote')), 'invalid_response', 'Invalid evidence.'],
])('logs only safe diagnostics for provider HTTP %i', async (status, response, failure, error) => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await expect(call(async () => Response.json(response, { status }))).rejects.toThrow(error);
    expect(log.mock.calls).toEqual([[ '[ScamLens DeepSeek failure]', JSON.stringify({ httpStatus: status, failure }) ]]);
  } finally {
    log.mockRestore();
  }
});

it('recovers whitespace-only OCR quote edits while keeping original offsets', () => {
  const message = '🔎 Let me know if\nyou can do this asap.';
  const result = normalizeAnalysis(sample('Let me know if you can do this asap.'), message);
  expect(result.warnings[0]).toMatchObject({ start: 3, end: message.length, matchedText: message.slice(3) });
});

it('escapes literal regex punctuation in whitespace recovery', () => {
  const message = 'Send (the\ncode) [now].';
  expect(normalizeAnalysis(sample('Send (the code) [now].'), message).warnings[0].matchedText).toBe(message);
});

it.each([
  ['send code', 'Send\ncode'],
  ['Send code!', 'Send\ncode.'],
  ['Send code', 'Send\nother code'],
  ['Send code', 'Send\ncode and Send\tcode'],
])('rejects non-whitespace edits or ambiguous evidence', (quote, message) => {
  expect(() => normalizeAnalysis(sample(quote), message)).toThrow('Invalid evidence');
});


describe('Unicode evidence contract', () => {
  it.each(['p4ssw0rd', 'pаssword', 'pass\u200bword', 'ｐａｓｓｗｏｒｄ', '𝐩𝐚𝐬𝐬𝐰𝐨𝐫𝐝', 'passwo\u0301rd', 'pass\u202eword\u202c', '👩🏽‍💻', 'שלום', '你好'])('keeps exact evidence %s after multi-code-unit characters', quote => {
    const message = `👨‍👩‍👧‍👦 🇺🇸 e\u0301 Send ${quote}, then ${quote}.`;
    const warning = normalizeAnalysis(sample(quote, 1), message).warnings[0];
    expect(warning.start).toBe(message.lastIndexOf(quote));
    expect(message.slice(warning.start, warning.end)).toBe(quote);
  });

  it.each([['p4ssw0rd', 'password'], ['pаssword', 'password'], ['pass\u200bword', 'password'], ['cafe\u0301', 'café']])('rejects altered evidence %s -> %s', (raw, changed) => {
    expect(() => normalizeAnalysis(sample(changed), `Send ${raw}.`)).toThrow('Invalid evidence');
  });

  it('asks for contextual obfuscation detection without treating scripts as evidence', async () => {
    const providerFetch = vi.fn(async () => Response.json(envelope(sample())));
    await call(providerFetch);
    const { instructions } = JSON.parse(providerFetch.mock.calls[0][1].body);
    expect(instructions).toContain('digit substitutions');
    expect(instructions).toContain('lookalike Unicode');
    expect(instructions).toContain('invisible separators');
    expect(instructions).toContain('Do not normalize, transliterate, translate, or correct evidence quotes');
    expect(instructions).toContain('Non-English scripts, accents, emojis, or mixed scripts alone are not warning evidence');
  });
});
