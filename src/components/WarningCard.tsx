import type { Warning } from '../lib/analyzeMessage';

interface WarningCardProps {
  warning: Warning;
}

export default function WarningCard({ warning }: WarningCardProps) {
  return (
    <article className="warning-card">
      <p className="warning-match">Found: “{warning.matchedText}”</p>
      <h3>{warning.title}</h3>
      <p>{warning.explanation}</p>
    </article>
  );
}
