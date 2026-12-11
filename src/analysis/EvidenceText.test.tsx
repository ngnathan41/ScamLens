import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import EvidenceText from './EvidenceText';
import WarningCard from './WarningCard';

describe('untrusted Unicode display', () => {
  it.each([0x061c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069])('exposes direction control U+%i as text', point => {
    const character = String.fromCodePoint(point);
    const output = renderToStaticMarkup(<EvidenceText text={`a${character}b`} />);
    expect(output).toContain(`[U+${point.toString(16).toUpperCase().padStart(4, '0')}]`);
    expect(output).not.toContain(character);
  });

  it('preserves emoji joiners, accents, non-Latin scripts, whitespace, and literal markup', () => {
    const text = '👩🏽‍💻 👨‍👩‍👧‍👦 🇺🇸 e\u0301 می\u200cروم שלום 你好\n\t<script>&';
    const output = renderToStaticMarkup(<EvidenceText text={text} />);
    expect(output).toBe('👩🏽‍💻 👨‍👩‍👧‍👦 🇺🇸 e\u0301 می\u200cروم שלום 你好\n\t&lt;script&gt;&amp;');
  });

  it.each(['', '\u0000', '\ud800', '\udfff'])('does not crash on empty or malformed input', text => {
    expect(() => renderToStaticMarkup(<EvidenceText text={text} />)).not.toThrow();
  });

  it('isolates a quoted RTL phrase from the surrounding label and exposes model controls', () => {
    const output = renderToStaticMarkup(<WarningCard warning={{ type: 'credentials', title: 'Warning', explanation: 'Text \u202efrom model', matchedText: 'שלום', start: 0, end: 4 }} />);
    expect(output).toContain('From the message “<bdi>שלום</bdi>”');
    expect(output).toContain('[U+202E]');
    expect(output).not.toContain('\u202e');
  });
});
