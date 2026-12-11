import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import ChecklistStep from './ChecklistStep';
import AnalysisResults from './analysis/AnalysisResults';
import { analyzeWithCloud } from './analysis/cloudAnalysis';
import { analyzeMessage, saferNextStep } from './analysis/localAnalysis';
import type { AnalysisResult } from './analysis/types';
import ScreenshotInput from './ocr/ScreenshotInput';
import { extractScreenshot } from './ocr/extractScreenshot';
import type { OcrProgress } from './ocr/ocrTypes';

const samples = [
  {
    label: '“Act now” account message',
    message: 'URGENT: Your account is locked. Verify your password immediately at https://bit.ly/example or your account will be suspended.',
  },
  {
    label: 'Request to pay with a gift card',
    message: 'Hello, I need you to buy a gift card and send me the number on the back. Please keep this between us.',
  },
  {
    label: 'Example with no warnings',
    message: 'Hello, could you take a look at the document I mentioned? Let me know when you have a moment.',
  },
];

function App() {
  const messageInput = useRef<HTMLTextAreaElement>(null);
  const screenshotInput = useRef<HTMLInputElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const cancelCloudButton = useRef<HTMLButtonElement>(null);
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const request = useRef<AbortController | null>(null);
  const analysisRequest = useRef<AbortController | null>(null);
  const screenshotUrl = useRef<string | null>(null);
  const [message, setMessage] = useState('');
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<OcrProgress | null>(null);
  const [ocrError, setOcrError] = useState('');
  const [messageError, setMessageError] = useState('');
  const [status, setStatus] = useState('');
  const [focusRequest, setFocusRequest] = useState<{ target: RefObject<HTMLElement> } | null>(null);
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
    focusRequest?.target.current?.focus();
  }, [focusRequest]);

  function replaceScreenshot(url: string | null) {
    if (screenshotUrl.current) URL.revokeObjectURL(screenshotUrl.current);
    screenshotUrl.current = url;
    setScreenshot(url);
  }

  function changeMessage(value: string) {
    setMessage(value);
    setMessageError('');
    setOcrError('');
    if (result || ocrError) setStatus('Message changed. Choose Check message for updated results.');
    setResult(null);
  }

  function loadSample(value: string) {
    if (pending) return;
    setCloudEnabled(false);
    replaceScreenshot(null);
    setMessage(value);
    setMessageError('');
    setResult(null);
    setOcrError('');
    setStatus('The example is in the box. Choose Check message to try it.');
    setFocusRequest({ target: messageInput });
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (pending || analysisRequest.current || request.current) return;
    if (!message.trim()) {
      setMessageError('Paste a message into the box or choose a screenshot. Then choose Check message.');
      setFocusRequest({ target: messageInput });
      return;
    }
    setMessageError('');
    const snapshot = message;
    function showLocal(fallback?: string) {
      const warnings = analyzeMessage(snapshot);
      setResult({ message: snapshot, warnings, source: 'local', nextStep: saferNextStep(warnings), fallback });
      setStatus(`${fallback ?? 'Checked on this device.'} ${warnings.length} possible warning signs found. Results are below. This does not prove the message is safe.`);
      setFocusRequest({ target: resultsHeading });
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
    setStatus('DeepSeek is checking your message. You can stop the check.');
    setFocusRequest({ target: cancelCloudButton });
    try {
      const analysis = await analyzeWithCloud(snapshot, controller.signal);
      if (!isCurrent()) return;
      setResult({ message: snapshot, ...analysis, source: 'deepseek' });
      setStatus(`DeepSeek finished checking. ${analysis.warnings.length} possible warning signs found. Results are below. This does not prove the message is safe.`);
      setFocusRequest({ target: resultsHeading });
    } catch (error) {
      if (!isCurrent()) return;
      showLocal(error instanceof Error ? error.message : 'DeepSeek could not check your message. ScamLens checked for common warning signs on this device.');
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
    setStatus('Check stopped. Your message is still in the box. To check it on this device, uncheck Use AI to check this message.');
    setFocusRequest({ target: messageInput });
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
    setMessageError('');
    setResult(null);
    setCloudEnabled(false);
    replaceScreenshot(null);
    setOcrError('');
    setStatus('Message, screenshot, and results cleared. Ready for a new message.');
    setFocusRequest({ target: messageInput });
  }

  function cancelScreenshot() {
    const previousRequest = request.current;
    request.current = null;
    previousRequest?.abort();
    setBusy(false);
    setProgress(null);
    setStatus('Screenshot reading stopped. You can still edit or paste a message.');
    setFocusRequest({ target: messageInput });
  }

  async function readScreenshot(file: File) {
    if (pending || request.current || analysisRequest.current) return;

    const controller = new AbortController();
    request.current = controller;
    const isCurrent = () => request.current === controller && !controller.signal.aborted;
    let lastAnnouncement = '';
    setBusy(true);
    setProgress({ stage: 'Checking screenshot' });
    setOcrError('');
    setStatus('Reading your screenshot. You can stop and paste the message instead.');
    setFocusRequest({ target: cancelButton });

    try {
      const text = await extractScreenshot(file, {
        engine: cloudEnabled ? 'deepseek' : 'local',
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
      setMessageError('');
      setResult(null);
      setStatus('The words from your screenshot are in the box. Fix any mistakes, then choose Check message.');
      setFocusRequest({ target: messageInput });
    } catch (error) {
      if (!isCurrent()) return;
      setOcrError(error instanceof Error ? error.message : 'The screenshot could not be read. Try another image or paste the message instead.');
      setStatus('');
      setFocusRequest({ target: screenshotInput });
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
        <div className="wordmark"><span className="lens-mark" aria-hidden="true" />ScamLens</div>
        <h1>Check a suspicious message</h1>
        <p>Follow three steps to understand the warning signs and decide what to do.</p>

        <section className="example-controls" aria-labelledby="examples-label">
          <h2 id="examples-label">Try an example</h2>
          <ul className="example-list" role="list">
            {samples.map((sample) => (
              <li key={sample.label}>
                <button type="button" disabled={pending} onClick={() => loadSample(sample.message)}>
                  {sample.label}
                </button>
              </li>
            ))}
          </ul>
        </section>
      </header>

      <div className="checklist">
        <ChecklistStep number={1} headingId="message-heading" title="Add your message" hint="Paste the text or choose a screenshot.">
          <form onSubmit={handleSubmit} noValidate>
            {screenshot && (
              <div className="screenshot-preview">
                <h3>Review your screenshot</h3>
                <p id="screenshot-help">Compare the screenshot with the text below and fix any mistakes before checking.</p>
                <img className="screenshot-image" src={screenshot} alt="Original screenshot of your message" />
                {!pending && <button type="button" className="text-button" onClick={reset}>Clear screenshot and message</button>}
              </div>
            )}
            <label className="message-label" htmlFor="message">{screenshot ? 'Check the words copied from your screenshot' : 'Message text'}</label>
            <textarea
              id="message"
              name="message"
              dir="auto"
              required
              aria-invalid={messageError ? true : undefined}
              ref={messageInput}
              value={message}
              onChange={(event) => changeMessage(event.target.value)}
              aria-describedby={`${screenshot ? 'screenshot-help privacy-note' : 'privacy-note'}${messageError ? ' message-error' : ''}`}
              disabled={pending}
              // Fallback for browsers without CSS field-sizing, including blank OCR lines.
              rows={Math.min(24, Math.max(screenshot ? 10 : 6, message.split(/\r\n?|\n/, 24).length))}
            />
            <p id="message-error" className="input-error" role="alert">{messageError}</p>
            <div className="cloud-option">
              <p id="privacy-note" className="supporting-text">
                {cloudEnabled
                  ? 'Checking sends your message text to DeepSeek. Choosing a file sends the whole picture to DeepSeek immediately.'
                  : 'Messages and screenshots stay on this device by default.'}
              </p>
              <label htmlFor="cloud-analysis">
                <input id="cloud-analysis" name="cloud-analysis" type="checkbox" checked={cloudEnabled} disabled={pending} aria-describedby="privacy-note" onChange={(event) => {
                  setCloudEnabled(event.target.checked);
                  setOcrError('');
                  setResult(null);
                  setStatus(result ? 'Choose Check message for updated results.' : '');
                }} />
                Use AI to check this message
              </label>
            </div>
            {checking && <div className="cloud-progress">
              <p>DeepSeek is checking your message…</p>
              <button ref={cancelCloudButton} type="button" className="secondary" onClick={cancelAnalysis}>Stop checking</button>
            </div>}
            <div className="button-row">
              <button type="submit" className="primary" disabled={pending}>
                Check message
              </button>
              <input
                id="screenshot"
                className="visually-hidden"
                ref={screenshotInput}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={pending}
                aria-invalid={ocrError ? true : undefined}
                aria-describedby={ocrError ? 'screenshot-formats privacy-note screenshot-error' : 'screenshot-formats privacy-note'}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (file) void readScreenshot(file);
                }}
              />
              <label className="file-button" htmlFor="screenshot">
                {cloudEnabled ? 'Send screenshot to DeepSeek' : 'Use a screenshot'}
              </label>
              {(message || result || screenshot || busy) && (
                <button type="button" className="text-button" onClick={reset}>
                  Clear message and results
                </button>
              )}
            </div>
          </form>
          <p className={result || pending ? 'visually-hidden' : 'status'} role="status">{status}</p>

          <ScreenshotInput
            busy={busy}
            progress={progress}
            ocrError={ocrError}
            cancelButton={cancelButton}
            onCancel={cancelScreenshot}
          />
        </ChecklistStep>

        <AnalysisResults result={result} headingRef={resultsHeading} checking={checking} />
      </div>
    </main>
  );
}

export default App;
