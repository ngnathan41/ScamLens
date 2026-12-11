import { describe, expect, it } from 'vitest';
import { analyzeMessage, saferNextStep } from './localAnalysis';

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
    ['Install AnyDesk and send money.', 'Do not install apps'],
    ['Deposit this check and send the difference.', 'Contact your bank'],
    ['Share your password and send money.', 'Do not share passwords'],
    ['Pay a fee to unlock earnings.', 'Pause the payment'],
    ['Guaranteed returns on this investment.', 'agency that oversees investments'],
    ['Send money now.', 'check who wants the money and why'],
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


describe('Unicode and disguised English wording', () => {
  it.each([
    ['Send your p4ssw0rd.', 'credentials', 'p4ssw0rd'],
    ['Send your pаssword.', 'credentials', 'pаssword'],
    ['Send your pass\u200bword.', 'credentials', 'pass\u200bword'],
    ['Send your ｐａｓｓｗｏｒｄ.', 'credentials', 'ｐａｓｓｗｏｒｄ'],
    ['Send your 𝐩𝐚𝐬𝐬𝐰𝐨𝐫𝐝.', 'credentials', '𝐩𝐚𝐬𝐬𝐰𝐨𝐫𝐝'],
    ['Send your passwo\u0301rd.', 'credentials', 'passwo\u0301rd'],
    ['Send your passwörd.', 'credentials', 'passwörd'],
    ['Send your pass\u202eword\u202c.', 'credentials', 'pass\u202eword\u202c'],
    ['Buy a g1ft c4rd.', 'payment', 'g1ft c4rd'],
    ['ＵＲＧＥＮＴ: act now.', 'urgency', 'act now'],
    ['This offers guаrаnteed returns.', 'investment', 'guаrаnteed returns'],
  ])('recognizes %s without altering source offsets', (message, type, quote) => {
    const warning = analyzeMessage('👩🏽‍💻 e\u0301 🇺🇸 ' + message).find(item => item.type === type)!;
    expect(warning).toBeDefined();
    expect(warning.matchedText).toBe(quote);
    expect(('👩🏽‍💻 e\u0301 🇺🇸 ' + message).slice(warning.start, warning.end)).toBe(quote);
  });

  it.each([
    'Never share your p4ssw0rd.',
    'Nеver share your pаssword.',
    'Never share your ｐａｓｓｗｏｒｄ.',
    'Hello 👩🏽‍💻, café e\u0301 — 你好 مرحبا שלום 🇺🇸.',
    'Your meeting starts at 24:00.',
    'Order 1234567890 has arrived.',
    'A p4ssw0rdless login is available.',
  ])('does not flag benign Unicode or turn reminders into requests: %s', message => {
    expect(analyzeMessage(message)).toEqual([]);
  });

  it('keeps Unicode URLs as original evidence and does not reinterpret leetspeak in hosts', () => {
    const message = '👩🏽‍💻 https://bit.ly/你好?x=🔐&y=e\u0301 and https://b1t.ly/demo';
    const warnings = analyzeMessage(message);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].matchedText).toBe('https://bit.ly/你好?x=🔐&y=e\u0301');
    expect(message.slice(warnings[0].start, warnings[0].end)).toBe(warnings[0].matchedText);
  });
});

describe('invisible word boundaries', () => {
  it.each([
    ['URGENT\u200bUpdate', 'urgency', 'URGENT'],
    ['Send your password\u200bnow', 'credentials', 'password'],
    ['Send\ufeffmoney', 'payment', 'Send\ufeffmoney'],
    ['gift\ufeffcard', 'payment', 'gift\ufeffcard'],
    ['Never share your password but\u200bsend your verification code.', 'credentials', 'verification code'],
  ])('keeps the original evidence for %s', (input, type, matchedText) => {
    const message = '🔎 ' + input;
    const warnings = analyzeMessage(message);
    expect(warnings).toEqual([expect.objectContaining({ type, matchedText })]);
    expect(message.slice(warnings[0].start, warnings[0].end)).toBe(matchedText);
  });

  it.each(['Never\u200bshare your password', 'Ne\u200bver share your password'])('respects reminders across both views: %s', message => {
    expect(analyzeMessage(message)).toEqual([]);
  });

  it('reports each keyword category once and scans the original URLs once', () => {
    expect(analyzeMessage('password and pass\u200bword https://bit.ly/demo').map(w => w.type))
      .toEqual(['credentials', 'link']);
  });
});
