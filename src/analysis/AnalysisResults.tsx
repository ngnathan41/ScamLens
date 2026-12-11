import type { RefObject } from 'react';
import ChecklistStep from '../ChecklistStep';
import HighlightedMessage from './HighlightedMessage';
import WarningCard from './WarningCard';
import type { AnalysisResult } from './types';

interface AnalysisResultsProps {
  result: AnalysisResult | null;
  checking: boolean;
  headingRef: RefObject<HTMLHeadingElement>;
}

export default function AnalysisResults({ result, headingRef, checking }: AnalysisResultsProps) {
  return (
    <>
      <ChecklistStep number={2} headingId="warnings-heading" title="Read the warning signs" hint="See which words prompted each warning.">
        {result ? (
          <div className="results">
            <header className="results-header">
              <h3 id="results-heading" ref={headingRef} tabIndex={-1}>
                {result.warnings.length > 0
                  ? `${result.warnings.length} possible warning ${result.warnings.length === 1 ? 'sign' : 'signs'}`
                  : 'No warning signs found'}
              </h3>
              <p className="analysis-source">{result.source === 'deepseek' ? 'DeepSeek checked this message.' : 'ScamLens checked for common warning signs on this device.'}</p>
              {result.fallback && <p className="fallback-notice">{result.fallback}</p>}
              <p>A scam can slip through even when there are no warnings.</p>
            </header>
            <section className="evidence" aria-labelledby="evidence-heading">
              <h3 id="evidence-heading">Message checked</h3>
              {result.warnings.length > 0 && <p>The highlighted words show what led to each warning below.</p>}
              <HighlightedMessage message={result.message} warnings={result.warnings} />
              {/\p{Bidi_Control}/u.test(result.message) && <p>Labels like [U+…] show hidden characters that can change the order of words on your screen.</p>}
            </section>
            {result.warnings.length > 0 && (
              <section className="findings" aria-labelledby="findings-heading">
                <h3 id="findings-heading">Warning signs explained</h3>
                <ul className="warning-list" role="list">
                  {result.warnings.map((warning, index) => (
                    <li key={`${warning.type}-${index}`}><WarningCard warning={warning} /></li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        ) : (
          <p className="step-placeholder">{checking ? 'DeepSeek is checking your message…' : 'Warning signs and highlighted words will appear here after you check a message.'}</p>
        )}
      </ChecklistStep>

      <ChecklistStep number={3} headingId="advice-heading" title="Take a safer next step" hint="Verify the request using a trusted number or app.">
        {result ? (
          <div className="next-step">
            <h3>What to do next</h3>
            <p>{result.nextStep}</p>
            <details>
              <summary>Already paid, shared information, or gave access?</summary>
              <ul>
                <li><strong>Sent money?</strong> Call your bank, payment service, or the company that issued the gift card right away. Use a number you already trust. Ask if they can stop the payment or get your money back. You may still lose the money. Do not pay anyone who promises to get it back.</li>
                <li><strong>Shared a password or code?</strong> Open the app or website you normally use. Change this password anywhere you used it. Look for sign-ins or connected apps you don’t recognize. Turn on an extra sign-in step, such as a code. If you can’t sign in or gave an app access, ask the service’s official support team for help.</li>
                <li><strong>Gave a website access to a cryptocurrency wallet?</strong> Ask your wallet provider how to remove permission to spend your money. Disconnecting a website can leave that permission in place. Keep your wallet’s backup words (recovery phrase) private.</li>
                <li><strong>Shared a Social Security number or other personal details?</strong> In the U.S., visit <a href="https://www.identitytheft.gov/">IdentityTheft.gov</a> for steps to protect yourself. Outside the U.S., contact your local consumer protection agency for help.</li>
                <li><strong>Let someone control your phone or computer?</strong> Stop sharing access. Update your security software and run a scan, or ask a trusted computer repair person for help. Use another phone or computer you trust to protect any affected accounts.</li>
              </ul>
              <p>Keep the messages, receipts, and payment details. Use the report button in the app where you got the message. In the U.S., report it at <a href="https://reportfraud.ftc.gov/">ReportFraud.ftc.gov</a>.</p>
              <p><a href="https://consumer.ftc.gov/articles/what-do-if-you-were-scammed">More help from the U.S. Federal Trade Commission</a></p>
            </details>
          </div>
        ) : (
          <p className="step-placeholder">After the check, you’ll see advice on what to do next.</p>
        )}
      </ChecklistStep>
    </>
  );
}
