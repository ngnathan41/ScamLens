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
});
