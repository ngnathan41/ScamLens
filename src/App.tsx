import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import HighlightedMessage from './components/HighlightedMessage';
import WarningCard from './components/WarningCard';
import { analyzeMessage, saferNextStep, type Warning } from './lib/analyzeMessage';
import { extractScreenshot, type OcrProgress } from './lib/ocr';
import { analyzeWithCloud } from './lib/cloudAnalysis';

interface AnalysisResult {
  message: string;
  warnings: Warning[];
  source: 'local' | 'deepseek';
  nextStep: string;
  fallback?: string;
}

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
  const cancelCloudButton = useRef<HTMLButtonElement>(null);
  const request = useRef<AbortController | null>(null);
  const analysisRequest = useRef<AbortController | null>(null);
  const screenshotUrl = useRef<string | null>(null);
  const [message, setMessage] = useState('');
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<OcrProgress | null>(null);
  const [ocrError, setOcrError] = useState('');
  const [status, setStatus] = useState('Ready to check a message.');
  const [focusRevision, setFocusRevision] = useState(0);
  const [cloudEnabled, setCloudEnabled] = useState(false);
  const [checking, setChecking] = useState(false);
  const pending = busy || checking;

  useEffect(() => () => {
    const previousOcr = request.current;
    const previousAnalysis = analysisRequest.current;
    request.current = null;
    analysisRequest.current = null;
    previousOcr?.abort();
    previousAnalysis?.abort();
    if (screenshotUrl.current) URL.revokeObjectURL(screenshotUrl.current);
    screenshotUrl.current = null;
  }, []);

  useEffect(() => {
    if (checking) cancelCloudButton.current?.focus();
    else if (busy) cancelButton.current?.focus();
    else if (focusRevision > 0) messageInput.current?.focus();
  }, [busy, checking, focusRevision]);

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
    if (pending) return;
    replaceScreenshot(null);
    setMessage(value);
    setResult(null);
    setOcrError('');
    setStatus('Example loaded. Choose Check message to see its results.');
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (pending || analysisRequest.current || request.current || !message.trim()) return;
    const snapshot = message;
    function showLocal(fallback?: string) {
      const warnings = analyzeMessage(snapshot);
      setResult({ message: snapshot, warnings, source: 'local', nextStep: saferNextStep(warnings), fallback });
      setStatus(`${fallback ?? 'Local check complete.'} ${warnings.length} possible warning signs found. Results are below. This does not prove the message is safe.`);
    }
    if (!cloudEnabled) {
      showLocal();
      return;
    }

    const controller = new AbortController();
    analysisRequest.current = controller;
    const isCurrent = () => analysisRequest.current === controller && !controller.signal.aborted;
    setResult(null);
    setChecking(true);
    setStatus('Analyzing the message with DeepSeek. You can cancel and keep your message.');
    setFocusRevision((value) => value + 1);
    try {
      const analysis = await analyzeWithCloud(snapshot, controller.signal);
      if (!isCurrent()) return;
      setResult({ message: snapshot, ...analysis, source: 'deepseek' });
      setStatus(`DeepSeek analysis complete. ${analysis.warnings.length} possible warning signs found. Results are below. This does not prove the message is safe.`);
    } catch (error) {
      if (!isCurrent()) return;
      showLocal(error instanceof Error ? error.message : 'Cloud analysis was unavailable. Limited local checks were used instead.');
    } finally {
      if (isCurrent()) {
        analysisRequest.current = null;
        setChecking(false);
      }
    }
  }

  function cancelAnalysis() {
    const previousAnalysis = analysisRequest.current;
    analysisRequest.current = null;
    previousAnalysis?.abort();
    setChecking(false);
    setStatus('Cloud analysis cancelled. Your message is unchanged. You can check it again or turn off cloud analysis.');
    setFocusRevision((value) => value + 1);
  }

  function reset() {
    const previousRequest = request.current;
    const previousAnalysis = analysisRequest.current;
    request.current = null;
    analysisRequest.current = null;
    previousRequest?.abort();
    previousAnalysis?.abort();
    setBusy(false);
    setChecking(false);
    setProgress(null);
    setMessage('');
    setResult(null);
    replaceScreenshot(null);
    setOcrError('');
    setStatus('Message, screenshot, and results cleared. Ready for a new message.');
    setFocusRevision((value) => value + 1);
  }

  function cancelScreenshot() {
    const previousRequest = request.current;
    request.current = null;
    previousRequest?.abort();
    setBusy(false);
    setProgress(null);
    setStatus('Screenshot reading cancelled. You can continue editing the message.');
  }

  async function readScreenshot(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || pending || request.current || analysisRequest.current) return;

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
      replaceScreenshot(URL.createObjectURL(file));
      setMessage(text);
      setResult(null);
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
              <button key={sample.label} type="button" className="secondary" disabled={pending} onClick={() => loadSample(sample.message)}>
                {sample.label}
              </button>
            ))}
          </div>
        </div>

        <div className="screenshot-input">
          <label htmlFor="screenshot">Choose a screenshot to read</label>
          <p id="screenshot-formats" className="supporting-text">PNG, JPEG, or WebP, up to 10 MiB and 16 megapixels. English text only. The image is read in your browser.</p>
          <input id="screenshot" type="file" accept="image/png,image/jpeg,image/webp" disabled={pending} aria-describedby="screenshot-formats" onChange={readScreenshot} />
          {busy && (
            <div className="ocr-progress">
              <label htmlFor="ocr-progress">{progress?.stage ?? 'Reading screenshot'}</label>
              <progress id="ocr-progress" max={100} value={progress?.percent} />
              <button ref={cancelButton} type="button" className="secondary" onClick={cancelScreenshot}>Cancel screenshot reading</button>
            </div>
          )}
          {ocrError && <p className="ocr-error" role="alert">{ocrError}</p>}
        </div>

        {screenshot && (
          <div className="screenshot-preview">
            <h3>Review screenshot text</h3>
            <p id="screenshot-help">Text recognition can make mistakes. Compare the image with the editable text below. Correct any missing or incorrect words before choosing Check message.</p>
            <img className="screenshot-image" src={screenshot} alt="Selected screenshot for comparison with the editable message text below." />
            {!pending && <button type="button" className="secondary" onClick={reset}>Return to pasted text</button>}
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
            disabled={pending}
            rows={8}
            placeholder="Paste a suspicious message here..."
          />
          <div className="cloud-option">
            <label htmlFor="cloud-analysis">
              <input id="cloud-analysis" type="checkbox" checked={cloudEnabled} disabled={pending} aria-describedby="cloud-privacy" onChange={(event) => {
                setCloudEnabled(event.target.checked);
                setResult(null);
                setStatus('Analysis choice changed. Choose Check message for new results.');
              }} />
              Use DeepSeek cloud analysis
            </label>
            <p id="cloud-privacy" className="supporting-text">When selected, Check message sends the editable message text to DeepSeek, an external AI provider. The screenshot image stays in your browser. AI can make mistakes.</p>
          </div>
          {checking && <div className="cloud-progress">
            <p>Analyzing with DeepSeek…</p>
            <button ref={cancelCloudButton} type="button" className="secondary" onClick={cancelAnalysis}>Cancel analysis and keep message</button>
          </div>}
          <div className="button-row">
            <button type="submit" className="primary" disabled={pending || !message.trim()}>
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
          <p className="analysis-source">{result.source === 'deepseek' ? 'Analysis source: DeepSeek cloud AI.' : 'Analysis source: limited local rules.'}</p>
          {result.fallback && <p className="fallback-notice">{result.fallback}</p>}
          <p>This does <strong>not</strong> prove the message is safe. Warnings and explanations can be incomplete or wrong.</p>
          <h3>Message checked</h3>
          <p>{result.warnings.length
            ? 'Marked text shows the evidence behind the warnings. Each warning also quotes the matching text below.'
            : result.source === 'deepseek'
              ? 'This is the text we checked. No warning signs were identified in this analysis.'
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
            </>
          ) : (
            <div className="no-match">
              <h3>{result.source === 'deepseek' ? 'No warning signs were identified in this analysis.' : 'No warning signs matched our current rules.'}</h3>
            </div>
          )}
          <div className="next-step">
            <h3>Safer next step</h3>
            <p>{result.nextStep}</p>
            <details>
              <summary>Already paid, shared information, or gave access?</summary>
              <ul>
                <li><strong>Sent money?</strong> Contact your bank, payment service, or gift-card issuer immediately through a trusted channel. Ask whether they can stop or reverse the payment. Recovery is not guaranteed; do not pay anyone promising to get it back.</li>
                <li><strong>Shared a password or code?</strong> Open the service’s known website or app, change the password (and any reused passwords), review account activity, and contact its official support if you cannot sign in. Turn on multifactor authentication. If you approved a login or app access, use official account settings or trusted IT support to review active sessions and connected apps.</li>
                <li><strong>Granted wallet access?</strong> Follow your wallet provider’s official guidance to review spending approvals. Disconnecting a website may not revoke them. Never give recovery phrases to a supposed recovery service.</li>
                <li><strong>Shared identity information?</strong> In the U.S., visit <a href="https://www.identitytheft.gov/">IdentityTheft.gov</a> for a recovery plan. Elsewhere, contact your local identity-theft or consumer-protection service.</li>
                <li><strong>Gave device access?</strong> End the remote session. Update your security software and run a scan; ask a trusted technician for help. Use another trusted device to secure exposed accounts.</li>
              </ul>
              <p>Keep messages, receipts, and transaction details. Report suspicious contact through the platform’s reporting tool. In the U.S., report it at <a href="https://reportfraud.ftc.gov/">ReportFraud.ftc.gov</a>.</p>
              <p>Guidance: <a href="https://consumer.ftc.gov/articles/what-do-if-you-were-scammed">FTC recovery steps</a>. ScamLens cannot verify a sender or guarantee recovery.</p>
            </details>
          </div>
        </section>
      )}
    </main>
  );
}

export default App;
