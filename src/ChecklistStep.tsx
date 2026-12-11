import type { ReactNode } from 'react';

interface ChecklistStepProps {
  number: number;
  headingId: string;
  title: string;
  hint: string;
  children: ReactNode;
}

export default function ChecklistStep({ number, headingId, title, hint, children }: ChecklistStepProps) {
  return (
    <section className="checklist-step" aria-labelledby={headingId}>
      <header className="step-header">
        <h2 id={headingId}>
          <span className="step-number" aria-hidden="true">{number}</span>
          <span><span className="visually-hidden">Step {number}. </span>{title}</span>
        </h2>
        <p>{hint}</p>
      </header>
      <div className="step-content">{children}</div>
    </section>
  );
}
