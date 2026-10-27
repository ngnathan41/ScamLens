import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { analyzeMessage, type Warning } from '../lib/analyzeMessage';
import HighlightedMessage from './HighlightedMessage';

function warning(start: number, end: number): Warning {
  return { type: 'urgency', title: 'Warning', explanation: 'Explanation', matchedText: '', start, end };
}

describe('HighlightedMessage', () => {
  it('merges unsorted overlapping and duplicate ranges without losing text or mutating warnings', () => {
    const warnings = [warning(4, 7), warning(2, 5), warning(2, 5), warning(7, 8)];
    const original = structuredClone(warnings);
    expect(renderToStaticMarkup(<HighlightedMessage message="0123456789" warnings={warnings} />)).toBe(
      '<p class="highlighted-message">01<mark>234567</mark>89</p>',
    );
    expect(warnings).toEqual(original);
  });

  it('highlights real overlapping warnings once while keeping the full raw message', () => {
    const message = '  Please pay immediately.\n';
    expect(renderToStaticMarkup(<HighlightedMessage message={message} warnings={analyzeMessage(message)} />)).toBe(
      '<p class="highlighted-message">  Please <mark>pay immediately</mark>.\n</p>',
    );
  });

  it('renders submitted markup literally and never creates clickable URLs', () => {
    const message = '<script>alert("x")</script> https://bit.ly/demo';
    const output = renderToStaticMarkup(<HighlightedMessage message={message} warnings={analyzeMessage(message)} />);
    expect(output).toBe('<p class="highlighted-message">&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; <mark>https://bit.ly/demo</mark></p>');
    expect(output).not.toMatch(/<script|<a\b/);
  });

  it('preserves whitespace and unmarked messages', () => {
    expect(renderToStaticMarkup(<HighlightedMessage message={'  No matches.\n\t'} warnings={[]} />)).toBe(
      '<p class="highlighted-message">  No matches.\n\t</p>',
    );
  });

  it('ignores malformed ranges instead of duplicating or dropping message text', () => {
    const warnings = [warning(-1, 2), warning(2, 8), warning(3, 1), warning(1.5, 2), warning(2, 2)];
    expect(renderToStaticMarkup(<HighlightedMessage message="abc" warnings={warnings} />)).toBe(
      '<p class="highlighted-message">abc</p>',
    );
  });
});
