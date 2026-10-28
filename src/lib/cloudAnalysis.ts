import type { Warning } from './analyzeMessage';

export interface CloudAnalysis {
  warnings: Warning[];
  nextStep: string;
}

const types = new Set(['urgency', 'credentials', 'payment', 'link', 'impersonation', 'secrecy', 'remote_access', 'upfront_fee', 'fake_check', 'investment', 'extortion']);
const unavailable = 'Cloud analysis was unavailable. Limited local checks were used instead.';

function validateResult(data: unknown, message: string): CloudAnalysis {
  const result = data as CloudAnalysis | null;
  if (!result || !Array.isArray(result.warnings) || result.warnings.length > 5
    || typeof result.nextStep !== 'string' || !result.nextStep.trim() || result.nextStep.length > 1000) {
    throw new Error(unavailable);
  }
  for (const warning of result.warnings) {
    if (!warning || !types.has(warning.type)
      || typeof warning.title !== 'string' || !warning.title.trim() || warning.title.length > 120
      || typeof warning.explanation !== 'string' || !warning.explanation.trim() || warning.explanation.length > 350
      || typeof warning.matchedText !== 'string' || !warning.matchedText.trim() || warning.matchedText.length > 500
      || !Number.isInteger(warning.start) || !Number.isInteger(warning.end)
      || warning.start < 0 || warning.end <= warning.start || warning.end > message.length
      || message.slice(warning.start, warning.end) !== warning.matchedText) {
      throw new Error(unavailable);
    }
  }
  return result;
}

export function analyzeWithCloud(message: string, signal: AbortSignal): Promise<CloudAnalysis> {
  if (message.length > 8000) {
    return Promise.reject(new Error('Cloud analysis supports up to 8,000 characters. Limited local checks were used for the full message instead.'));
  }
  return new Promise((resolve, reject) => {
    const controller = new AbortController();
    let done = false;

    function finish(error?: Error, result?: CloudAnalysis) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      controller.abort();
      if (error) reject(error);
      else resolve(result!);
    }

    function cancel() {
      finish(new DOMException('Cloud analysis cancelled.', 'AbortError'));
    }

    const timer = setTimeout(() => finish(new Error('Cloud analysis took too long. Limited local checks were used instead.')), 25_000);
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) {
      cancel();
      return;
    }

    void (async () => {
      try {
        const response = await fetch('/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message }),
          signal: controller.signal,
          cache: 'no-store',
        });
        if (done) return;
        if (!response.ok) throw new Error(unavailable);
        const result = validateResult(await response.json(), message);
        finish(undefined, result);
      } catch {
        finish(new Error(unavailable));
      }
    })();
  });
}
