import { describe, expect, it } from 'vitest';
import { analyzeMessage, saferNextStep } from './analyzeMessage';

describe('analyzeMessage', () => {
  it('detects urgency', () => {
    const results = analyzeMessage('URGENT: your account is locked. Act now.');
    expect(results.some((item) => item.type === 'urgency')).toBe(true);
  });

  it('detects sensitive information requests', () => {
    const results = analyzeMessage('Reply with your password and verification code.');
    expect(results.some((item) => item.type === 'credentials')).toBe(true);
  });

  it.each([
    'Please review the className property.',
    'Send mySSN.',
    'Send SSNumber.',
    'Send myone-time passcode.',
    'Send one-time passcodes.',
  ])('does not match credential terms inside larger words: %s', (message) => {
    expect(analyzeMessage(message)).toEqual([]);
  });

  it.each([
    ['sSn', 'sSn', 0, 3],
    ['Send (SsN).', 'SsN', 6, 9],
    ['Send ssN', 'ssN', 5, 8],
    ['className; sSn', 'sSn', 11, 14],
    ['  🔎\nOne-TiMe PaSsCoDe.', 'One-TiMe PaSsCoDe', 5, 22],
  ])('detects standalone credential terms with exact evidence: %s', (message, matchedText, start, end) => {
    const results = analyzeMessage(message);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ type: 'credentials', matchedText, start, end });
    expect(message.slice(start, end)).toBe(matchedText);
  });

  it('preserves existing credential priority when a passcode appears earlier', () => {
    const message = 'one-time passcode; Send your recovery phrase.';
    const results = analyzeMessage(message);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      type: 'credentials', matchedText: 'Send your recovery phrase', start: 19, end: 44,
    });
  });

  it.each([
    ['Act now', 'urgency', 'Act now'],
    ['This is urgent.', 'urgency', 'urgent'],
    ['Respond urgently.', 'urgency', 'urgently'],
    ['Pay by gift card.', 'payment', 'gift card'],
    ['Pay in cryptocurrency.', 'payment', 'cryptocurrency'],
    ['Reply with your password.', 'credentials', 'password'],
    ['Reply with your verification code.', 'credentials', 'verification code'],
    ['Reply with your verification\ncode.', 'credentials', 'verification\ncode'],
    ['Never share your password. Reply with your password.', 'credentials', 'password'],
    ['Never share your password\nReply with your password.', 'credentials', 'password'],
    ['Don’t send your password, but reply with your verification code.', 'credentials', 'verification code'],
    ['See example.org/bit.ly and (BIT.LY/demo).', 'link', 'BIT.LY/demo'],
    ['See BIT。LY/demo.', 'link', 'BIT。LY/demo'],
    ['See “tinyurl.com/demo” for details.', 'link', 'tinyurl.com/demo'],
    ['See <https://bit.ly/example>.', 'link', 'https://bit.ly/example'],
  ] as const)('finds the correct evidence in %s', (message, type, matchedText) => {
    const [warning, ...others] = analyzeMessage(message);
    const start = message.lastIndexOf(matchedText);
    expect(others).toEqual([]);
    expect(warning).toMatchObject({ type, matchedText, start, end: start + matchedText.length });
  });

  it.each([
    'The insurgent group left.',
    'The cryptography lecture starts at noon.',
    'Never share your password.',
    'Do not send your password or verification code to anyone.',
    'Never send your recovery phrase.',
    'Never confirm your identity through an unsolicited link.',
    'Use a passwordless login.',
    'I am uninstalling AnyDesk.',
    'They offered unguaranteed returns.',
    'See bit.ly.example, notbit.ly, and bit.ly-example.',
    'See bit.ly。example/x, bit.ly．example/x, and bit.ly｡example/x.',
    'Write to www.example@bit.ly.',
    'Write to name@bit.ly or look at example.org/?next=bit.ly/demo.',
    'See https://example.org/bit.ly/demo.',
  ])('does not flag %s', (message) => {
    expect(analyzeMessage(message)).toEqual([]);
  });

  it('detects shortened links', () => {
    const results = analyzeMessage('Open https://bit.ly/example to verify your account.');
    expect(results.some((item) => item.type === 'link')).toBe(true);
  });

  it('does not call a message safe when nothing matches', () => {
    expect(analyzeMessage('Dinner is at 6 tonight.')).toEqual([]);
  });

  it('keeps exact raw-text offsets including whitespace, case, and emoji', () => {
    const message = '  🔎\nURGENT: share your PASSWORD and send money at HTTPS://BIT.LY/demo.  ';
    const results = analyzeMessage(message);
    expect(results.map(({ type }) => type)).toEqual(['urgency', 'credentials', 'payment', 'link']);
    for (const warning of results) {
      expect(message.slice(warning.start, warning.end)).toBe(warning.matchedText);
      expect(warning.start).toBe(message.indexOf(warning.matchedText));
    }
    expect(results[0].start).toBe(5);
    expect(results[3].matchedText).toBe('HTTPS://BIT.LY/demo');
  });

  it('preserves one keyword warning per category and existing pattern priority', () => {
    const message = 'URGENT: verification code, password, password. Act now. Gift card or send money.';
    expect(analyzeMessage(message).map(({ type, matchedText }) => ({ type, matchedText }))).toEqual([
      { type: 'urgency', matchedText: 'Act now' },
      { type: 'credentials', matchedText: 'password' },
      { type: 'payment', matchedText: 'Gift card' },
    ]);
  });

  it('keeps overlapping evidence for urgency and payment warnings', () => {
    const message = 'Please pay immediately.';
    const [urgency, payment] = analyzeMessage(message);
    expect(urgency.matchedText).toBe('immediately');
    expect(payment.matchedText).toBe('pay immediately');
    expect(urgency.end).toBe(payment.end);
    expect(urgency.start).toBeGreaterThan(payment.start);
  });

  it('tracks each repeated URL at its own position and excludes prose punctuation', () => {
    const message = 'See (https://bit.ly/demo), then https://bit.ly/demo!';
    const results = analyzeMessage(message);
    expect(results).toHaveLength(2);
    expect(results.map(({ matchedText }) => matchedText)).toEqual(['https://bit.ly/demo', 'https://bit.ly/demo']);
    expect(results.map(({ start }) => start)).toEqual([message.indexOf('https://'), message.lastIndexOf('https://')]);
    for (const warning of results) {
      expect(message.slice(warning.start, warning.end)).toBe(warning.matchedText);
    }
  });

  it('recognizes a punctuated bare shortener host and case-insensitive www prefix', () => {
    const message = 'Visit HTTPS://BIT.LY. Or WWW.TINYURL.COM/example;';
    expect(analyzeMessage(message).map(({ matchedText }) => matchedText)).toEqual([
      'HTTPS://BIT.LY', 'WWW.TINYURL.COM/example',
    ]);
  });

  it('ignores invalid URLs and hosts that merely include a shortener name', () => {
    expect(analyzeMessage('https:// http://bit.ly.evil.example/x https://example.com/bit.ly')).toEqual([]);
  });
});

describe('expanded warning guidance', () => {
  it.each([
    ['Please keep this between us.', 'secrecy'],
    ['Install AnyDesk so I can fix your computer.', 'remote_access'],
    ['Pay a fee to unlock your earnings.', 'upfront_fee'],
    ['Deposit this check and send the difference to us.', 'fake_check'],
    ['This offers guaranteed returns.', 'investment'],
  ])('highlights evidence in %s', (message, type) => {
    const warning = analyzeMessage(message).find((item) => item.type === type)!;
    expect(warning).toBeDefined();
    expect(message.slice(warning.start, warning.end)).toBe(warning.matchedText);
    expect(warning.explanation.length).toBeLessThanOrEqual(350);
  });
  it.each(['I installed a new app yesterday.', 'Your check arrived.', 'Here is my investment reading list.', 'The job interview is tomorrow.'])('avoids broad new matches: %s', (message) => {
    expect(analyzeMessage(message)).toEqual([]);
  });
});


describe('saferNextStep', () => {
  it.each([
    ['Install AnyDesk and send money.', 'Do not install software'],
    ['Deposit this check and send the difference.', 'Contact your bank'],
    ['Share your password and send money.', 'Do not reply with passwords'],
    ['Pay a fee to unlock earnings.', 'Pause the payment'],
    ['Guaranteed returns on this investment.', 'financial regulator'],
    ['Send money now.', 'Confirm the purpose and recipient'],
    ['Keep this between us.', 'talk with someone you trust'],
    ['Visit https://bit.ly/test', 'Leave the message’s link unopened'],
    ['Dinner is ready.', 'Contact the person or organization'],
  ])('gives specific advice for %s', (message, advice) => {
    expect(saferNextStep(analyzeMessage(message))).toContain(advice);
  });
});

it('detects a recovery phrase request with exact evidence', () => {
  const message = '🔎 Send your recovery phrase to support.';
  const warning = analyzeMessage(message).find((item) => item.type === 'credentials')!;
  expect(message.slice(warning.start, warning.end)).toBe('Send your recovery phrase');
  expect(saferNextStep([warning])).toContain('recovery phrases');
});

it.each(['Never pay anyone who threatens to expose photos.', 'Pay me or I will expose your photos.'])('leaves contextual extortion classification to cloud analysis: %s', (message) => {
  expect(analyzeMessage(message).some((item) => item.type === 'extortion')).toBe(false);
});
