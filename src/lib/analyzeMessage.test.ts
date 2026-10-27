import { describe, expect, it } from 'vitest';
import { analyzeMessage } from './analyzeMessage';

describe('analyzeMessage', () => {
  it('detects urgency', () => {
    const results = analyzeMessage('URGENT: your account is locked. Act now.');
    expect(results.some((item) => item.type === 'urgency')).toBe(true);
  });

  it('detects sensitive information requests', () => {
    const results = analyzeMessage('Reply with your password and verification code.');
    expect(results.some((item) => item.type === 'credentials')).toBe(true);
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
