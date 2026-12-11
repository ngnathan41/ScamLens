import EvidenceText from './EvidenceText';
import type { Warning } from './types';

interface WarningCardProps {
  warning: Warning;
}

export default function WarningCard({ warning }: WarningCardProps) {
  return (
    <article className="warning-card">
      <h4>{warning.title}</h4>
      <p className="warning-match">From the message “<bdi><EvidenceText text={warning.matchedText} /></bdi>”</p>
      <p dir="auto"><EvidenceText text={warning.explanation} /></p>
    </article>
  );
}
