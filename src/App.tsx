import { FormEvent, useState } from 'react';
import WarningCard from './components/WarningCard';
import { analyzeMessage, type Warning } from './lib/analyzeMessage';

const sample =
  'URGENT: Your account is locked. Verify your password immediately at https://bit.ly/example or your account will be suspended.';

function App() {
  const [message, setMessage] = useState('');
  const [warnings, setWarnings] = useState<Warning[] | null>(null);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = message.trim();
    if (!trimmed) return;
    setWarnings(analyzeMessage(trimmed));
  }

  function reset() {
    setMessage('');
    setWarnings(null);
  }

  return (
    <main className="page-shell">
      <header className="hero">
        <span className="eyebrow">SCAMLENS</span>
        <h1>Check a suspicious message</h1>
        <p>
          Paste a text or email below. ScamLens points out possible warning signs and explains them in plain language.
        </p>
      </header>

      <section className="panel" aria-labelledby="message-heading">
        <h2 id="message-heading">Message</h2>
        <form onSubmit={handleSubmit}>
          <label htmlFor="message">Paste the message you want to check</label>
          <textarea
            id="message"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            rows={8}
            placeholder="Paste a suspicious message here..."
          />
          <div className="button-row">
            <button type="submit" className="primary" disabled={!message.trim()}>
              Check message
            </button>
            <button type="button" className="secondary" onClick={() => setMessage(sample)}>
              Try example
            </button>
            {(message || warnings) && (
              <button type="button" className="text-button" onClick={reset}>
                Clear
              </button>
            )}
          </div>
        </form>
      </section>

      {warnings !== null && (
        <section className="results" aria-live="polite" aria-labelledby="results-heading">
          <h2 id="results-heading">What we found</h2>
          {warnings.length > 0 ? (
            <>
              <p className="summary">
                We found {warnings.length} possible warning {warnings.length === 1 ? 'sign' : 'signs'}.
              </p>
              <div className="warning-list">
                {warnings.map((warning, index) => (
                  <WarningCard key={`${warning.type}-${index}`} warning={warning} />
                ))}
              </div>
              <div className="next-step">
                <h3>Safer next step</h3>
                <p>
                  Do not use a link or contact method from the suspicious message. If it claims to be from an organization you know, contact that organization using a website or phone number you already trust.
                </p>
              </div>
            </>
          ) : (
            <div className="no-match">
              <h3>No warning signs matched our current rules.</h3>
              <p>
                This does <strong>not</strong> prove the message is safe. If you are unsure, contact the person or organization through a method you already trust.
              </p>
            </div>
          )}
        </section>
      )}

      <section className="coming-soon" aria-label="Planned feature">
        <strong>Next planned feature:</strong> screenshot upload with editable extracted text before analysis.
      </section>
    </main>
  );
}

export default App;
