import type { ReactNode } from 'react';
import EvidenceText from './EvidenceText';
import type { Warning } from './types';

interface HighlightedMessageProps {
  message: string;
  warnings: Warning[];
}

export default function HighlightedMessage({ message, warnings }: HighlightedMessageProps) {
  const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(message);
  const ranges: { start: number; end: number }[] = [];
  const ordered = warnings
    .filter(({ start, end }) => Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end > start && end <= message.length)
    .map(({ start, end }) => {
      // A quote may match part of an emoji or combining sequence; highlight the whole visible character.
      const first = segments.containing(start)!;
      const last = segments.containing(end - 1)!;
      return { start: first.index, end: last.index + last.segment.length };
    })
    .sort((a, b) => a.start - b.start || a.end - b.end);

  for (const range of ordered) {
    const previous = ranges[ranges.length - 1];
    if (previous && range.start <= previous.end) {
      previous.end = Math.max(previous.end, range.end);
    } else {
      ranges.push(range);
    }
  }

  const content: ReactNode[] = [];
  let cursor = 0;
  for (const { start, end } of ranges) {
    content.push(<EvidenceText key={`text-${cursor}`} text={message.slice(cursor, start)} />);
    content.push(<mark key={start}><EvidenceText text={message.slice(start, end)} /></mark>);
    cursor = end;
  }
  content.push(<EvidenceText key={`text-${cursor}`} text={message.slice(cursor)} />);

  return <p className="highlighted-message" dir="auto">{content}</p>;
}
