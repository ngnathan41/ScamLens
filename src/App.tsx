import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import HighlightedMessage from './components/HighlightedMessage';
import WarningCard from './components/WarningCard';
import { analyzeMessage, type Warning } from './lib/analyzeMessage';
import { extractScreenshot, type OcrProgress } from './lib/ocr';

const samples = [
  {
    label: 'Urgent account request',
    message: 'URGENT: Your account is locked. Verify your password immediately at https://bit.ly/example or your account will be suspended.',
  },
  {
    label: 'Gift-card payment request',
    message: 'Hello, I need you to buy a gift card and send me the number on the back. Please keep this between us.',
  },
  {
    label: 'No matching warning signs',
    message: 'Hello, could you take a look at the document I mentioned? Let me know when you have a moment.',
  },
];

function App() {
  const messageInput = useRef<HTMLTextAreaElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const request = useRef<AbortController | null>(null);
  const screenshotUrl = useRef<string | null>(null);
  const [message, setMessage] = useState('');
  const [result, setResult] = useState<{ message: string; warnings: Warning[] } | null>(null);
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<OcrProgress | null>(null);
  const [ocrError, setOcrError] = useState('');
  const [status, setStatus] = useState('Ready to check a message.');
  const [focusRevision, setFocusRevision] = useState(0);

  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
    if (screenshotUrl.current) URL.revokeObjectURL(screenshotUrl.current);
    screenshotUrl.current = null;
  }, []);

  useEffect(() => {
    if (busy) cancelButton.current?.focus();
    else if (focusRevision > 0) messageInput.current?.focus();
  }, [busy, focusRevision]);

  function replaceScreenshot(url: string | null) {
    if (screenshotUrl.current) URL.revokeObjectURL(screenshotUrl.current);
    screenshotUrl.current = url;
    setScreenshot(url);
  }

  function changeMessage(value: string) {
    setMessage(value);
    setOcrError('');
    if (result || ocrError) setStatus('Message changed. Choose Check message for updated results.');
    setResult(null);
  }

  function loadSample(value: string) {
    if (busy) return;
    replaceScreenshot(null);
    setMessage(value);
    setResult(null);
    setOcrError('');
    setStatus('Example loaded. Choose Check message to see its results.');
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy || !message.trim()) return;
    const warnings = analyzeMessage(message);
    setResult({ message, warnings });
    setStatus(warnings.length
      ? `Check complete. ${warnings.length} possible warning ${warnings.length === 1 ? 'sign' : 'signs'} found. Results are below.`
      : 'Check complete. No warning signs matched our current rules. This does not prove the message is safe. Results are below.');
  }

  function reset() {
    const previousRequest = request.current;
    request.current = null;
    previousRequest?.abort();
    setBusy(false);
    setProgress(null);
    setMessage('');
    setResult(null);
    replaceScreenshot(null);
    setOcrError('');
    setStatus('Message, screenshot, and results cleared. Ready for a new message.');
    setFocusRevision((value) => value + 1);
  }

  async function readScreenshot(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || busy || request.current) return;

    const controller = new AbortController();
    request.current = controller;
    const isCurrent = () => request.current === controller && !controller.signal.aborted;
    let lastAnnouncement = '';
    setBusy(true);
    setProgress({ stage: 'Checking screenshot' });
    setOcrError('');
    setStatus('Checking screenshot. You can cancel and return to pasted text.');
    setFocusRevision((value) => value + 1);

    try {
      const text = await extractScreenshot(file, {
        signal: controller.signal,
        onValidated: () => {
          if (!isCurrent()) return;
          replaceScreenshot(URL.createObjectURL(file));
          setMessage('');
          setResult(null);
        },
        onProgress: (update) => {
          if (!isCurrent()) return;
          setProgress(update);
          const announcement = update.percent === undefined
            ? update.stage
            : `${update.stage}: ${Math.floor(update.percent / 10) * 10} percent.`;
          if (announcement !== lastAnnouncement) {
            setStatus(announcement);
            lastAnnouncement = announcement;
          }
        },
      });
      if (!isCurrent()) return;
      setMessage(text);
      setStatus('Screenshot text is ready. Compare it with the image and correct any mistakes, then choose Check message.');
    } catch (error) {
      if (!isCurrent()) return;
      setOcrError(error instanceof Error ? error.message : 'The screenshot could not be read. Try another image or paste the message instead.');
      setStatus('Screenshot reading did not finish. Review the error below or paste the message instead.');
    } finally {
      if (isCurrent()) {
        request.current = null;
        setBusy(false);
        setProgress(null);
      }
    }
  }

  return (
    <main className="page-shell">
      <header className="hero">
        <span className="eyebrow">SCAMLENS</span>
        <h1>Check a suspicious message</h1>
        <p>
          Paste a text or email, or choose a screenshot. ScamLens points out possible warning signs and explains them in plain language.
        </p>
      </header>

      <section className="panel" aria-labelledby="message-heading">
        <h2 id="message-heading">Message</h2>
        <div className="example-controls" role="group" aria-labelledby="examples-label">
          <p id="examples-label">Try a made-up message</p>
          <div className="button-row">
            {samples.map((sample) => (
              <button key={sample.label} type="button" className="secondary" disabled={busy} onClick={() => loadSample(sample.message)}>
                {sample.label}
              </button>
            ))}
          </div>
        </div>

        <div className="screenshot-input">
          <label htmlFor="screenshot">Choose a screenshot to read</label>
          <p id="screenshot-formats" className="supporting-text">PNG, JPEG, or WebP, up to 10 MiB and 16 megapixels. English text only. The image is read in your browser.</p>
          <input id="screenshot" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} aria-describedby="screenshot-formats" onChange={readScreenshot} />
          {busy && (
            <div className="ocr-progress">
              <label htmlFor="ocr-progress">{progress?.stage ?? 'Reading screenshot'}</label>
              <progress id="ocr-progress" max={100} value={progress?.percent} />
              <button ref={cancelButton} type="button" className="secondary" onClick={reset}>Cancel and return to pasted text</button>
            </div>
          )}
          {ocrError && <p className="ocr-error" role="alert">{ocrError}</p>}
        </div>

        {screenshot && (
          <div className="screenshot-preview">
            <h3>Review screenshot text</h3>
            <p id="screenshot-help">Text recognition can make mistakes. Compare the image with the editable text below. Correct any missing or incorrect words before choosing Check message.</p>
            <img className="screenshot-image" src={screenshot} alt="Selected screenshot for comparison with the editable message text below." />
            {!busy && <button type="button" className="secondary" onClick={reset}>Return to pasted text</button>}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <label htmlFor="message">{screenshot ? 'Review and correct the extracted text' : 'Paste the message you want to check'}</label>
          <textarea
            id="message"
            ref={messageInput}
            value={message}
            onChange={(event) => changeMessage(event.target.value)}
            aria-describedby={screenshot ? 'screenshot-help privacy-note' : 'privacy-note'}
            disabled={busy}
            rows={8}
            placeholder="Paste a suspicious message here..."
          />
          <p id="privacy-note" className="supporting-text">This prototype checks the text in your browser. No account is needed.</p>
          <div className="button-row">
            <button type="submit" className="primary" disabled={busy || !message.trim()}>
              Check message
            </button>
            {(message || result || screenshot || busy) && (
              <button type="button" className="text-button" onClick={reset}>
                Clear
              </button>
            )}
          </div>
        </form>
        <p className="status" role="status">{status}</p>
      </section>

      {result !== null && (
        <section className="results" aria-labelledby="results-heading">
          <h2 id="results-heading">What we found</h2>
          <h3>Message checked</h3>
          <p>{result.warnings.length
            ? 'Marked text shows the evidence behind the warnings. Each warning also quotes the matching text below.'
            : 'This is the text we checked. No text matched our current warning rules.'}</p>
          <HighlightedMessage message={result.message} warnings={result.warnings} />
          {result.warnings.length > 0 ? (
            <>
              <p className="summary">
                We found {result.warnings.length} possible warning {result.warnings.length === 1 ? 'sign' : 'signs'}.
              </p>
              <div className="warning-list">
                {result.warnings.map((warning, index) => (
                  <WarningCard key={`${warning.type}-${index}`} warning={warning} />
                ))}
              </div>
              <div className="next-step">
                <h3>Safer next step</h3>
                <p>
                  Do not use a link or contact method from the suspicious message. Do not send money or share passwords or codes in response.
                  If it claims to be from someone you know, contact that person or organization using a method you already trust.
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
    </main>
  );
}

export default App;
