import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { analyzeMessage } from './localAnalysis';
import type { Warning } from './types';
import HighlightedMessage from './HighlightedMessage';

function warning(start: number, end: number): Warning {
  return { type: 'urgency', title: 'Warning', explanation: 'Explanation', matchedText: '', start, end };
}

describe('HighlightedMessage', () => {
  it('merges unsorted overlapping and duplicate ranges without losing text or mutating warnings', () => {
    const warnings = [warning(4, 7), warning(2, 5), warning(2, 5), warning(7, 8)];
    const original = structuredClone(warnings);
    expect(renderToStaticMarkup(<HighlightedMessage message="0123456789" warnings={warnings} />)).toBe(
      '<p class="highlighted-message" dir="auto">01<mark>234567</mark>89</p>',
    );
    expect(warnings).toEqual(original);
  });

  it('highlights real overlapping warnings once while keeping the full raw message', () => {
    const message = '  Please pay immediately.\n';
    expect(renderToStaticMarkup(<HighlightedMessage message={message} warnings={analyzeMessage(message)} />)).toBe(
      '<p class="highlighted-message" dir="auto">  Please <mark>pay immediately</mark>.\n</p>',
    );
  });

  it('renders submitted markup literally and never creates clickable URLs', () => {
    const message = '<script>alert("x")</script> https://bit.ly/demo';
    const output = renderToStaticMarkup(<HighlightedMessage message={message} warnings={analyzeMessage(message)} />);
    expect(output).toBe('<p class="highlighted-message" dir="auto">&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; <mark>https://bit.ly/demo</mark></p>');
    expect(output).not.toMatch(/<script|<a\b/);
  });

  it('preserves whitespace and unmarked messages', () => {
    expect(renderToStaticMarkup(<HighlightedMessage message={'  No matches.\n\t'} warnings={[]} />)).toBe(
      '<p class="highlighted-message" dir="auto">  No matches.\n\t</p>',
    );
  });

  it('ignores malformed ranges instead of duplicating or dropping message text', () => {
    const warnings = [warning(-1, 2), warning(2, 8), warning(3, 1), warning(1.5, 2), warning(2, 2)];
    expect(renderToStaticMarkup(<HighlightedMessage message="abc" warnings={warnings} />)).toBe(
      '<p class="highlighted-message" dir="auto">abc</p>',
    );
  });
});


it.each(['👨‍👩‍👧‍👦', '👩🏽‍💻', '🇺🇸', 'e\u0301', 'שלום', 'مرحبا', '你好', '<>&"\''])('preserves Unicode text and exact highlights: %s', quote => {
  const message = `Before ${quote} after`;
  const output = renderToStaticMarkup(<HighlightedMessage message={message} warnings={[warning(7, 7 + quote.length)]} />);
  const escaped = renderToStaticMarkup(<span>{quote}</span>).slice(6, -7);
  expect(output).toContain(`<mark>${escaped}</mark>`);
  expect(output).toContain('Before ');
  expect(output).toContain(' after');
});

it('isolates text direction and shows directional controls instead of executing them visually', () => {
  const message = 'שלום pass\u202eword\u202c';
  const output = renderToStaticMarkup(<HighlightedMessage message={message} warnings={[]} />);
  expect(output).toContain('dir="auto"');
  expect(output).toContain('[U+202E]');
  expect(output).toContain('[U+202C]');
  expect(output).not.toContain('\u202e');
});


it.each([
  ['👩🏽‍💻', 1, 2], ['👨‍👩‍👧‍👦', 3, 5], ['🇺🇸', 0, 2], ['e\u0301', 0, 1], ['e\u0301', 1, 2],
])('expands partial evidence to a whole visible character: %s', (cluster, start, end) => {
  const message = `x ${cluster} y`;
  const evidence = warning(2 + start, 2 + end);
  const original = structuredClone(evidence);
  const output = renderToStaticMarkup(<HighlightedMessage message={message} warnings={[evidence]} />);
  expect(output).toContain(`x <mark>${cluster}</mark> y`);
  expect(evidence).toEqual(original);
});
