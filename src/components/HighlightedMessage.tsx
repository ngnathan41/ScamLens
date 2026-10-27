import type { ReactNode } from 'react';
import type { Warning } from '../lib/analyzeMessage';

interface HighlightedMessageProps {
  message: string;
  warnings: Warning[];
}

export default function HighlightedMessage({ message, warnings }: HighlightedMessageProps) {
  const ranges: { start: number; end: number }[] = [];
  const ordered = warnings
    .filter(({ start, end }) => Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end > start && end <= message.length)
    .map(({ start, end }) => ({ start, end }))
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
    content.push(message.slice(cursor, start));
    content.push(<mark key={start}>{message.slice(start, end)}</mark>);
    cursor = end;
  }
  content.push(message.slice(cursor));

  return <p className="highlighted-message">{content}</p>;
}
