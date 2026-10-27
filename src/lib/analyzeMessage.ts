export type WarningType = 'urgency' | 'credentials' | 'payment' | 'link';

export interface Warning {
  type: WarningType;
  title: string;
  explanation: string;
  matchedText: string;
  // UTF-16 offsets into the original message; end is exclusive.
  start: number;
  end: number;
}

const urgencyPatterns = [
  /act now/i,
  /immediately/i,
  /urgent/i,
  /within 24 hours/i,
  /account (?:will be|is) (?:closed|locked|suspended)/i,
];

const credentialPatterns = [
  /password/i,
  /verification code/i,
  /social security/i,
  /ssn/i,
  /confirm your identity/i,
  /login information/i,
];

const paymentPatterns = [
  /gift card/i,
  /wire transfer/i,
  /send money/i,
  /payment required/i,
  /pay immediately/i,
  /crypto(?:currency)?/i,
];

const shortenerHosts = new Set(['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly']);

function firstMatch(message: string, patterns: RegExp[]): Pick<Warning, 'matchedText' | 'start' | 'end'> | null {
  for (const pattern of patterns) {
    const match = message.match(pattern);
    if (match?.[0] && match.index !== undefined) {
      return { matchedText: match[0], start: match.index, end: match.index + match[0].length };
    }
  }
  return null;
}

export function analyzeMessage(message: string): Warning[] {
  const warnings: Warning[] = [];

  const urgency = firstMatch(message, urgencyPatterns);
  if (urgency) {
    warnings.push({
      type: 'urgency',
      title: 'Pressure to act quickly',
      explanation:
        'Scam messages often create urgency so you act before checking whether the request is real.',
      ...urgency,
    });
  }

  const credentials = firstMatch(message, credentialPatterns);
  if (credentials) {
    warnings.push({
      type: 'credentials',
      title: 'Request for sensitive information',
      explanation:
        'Be careful when a message asks for passwords, codes, or identity information. Contact the organization another way before sharing anything.',
      ...credentials,
    });
  }

  const payment = firstMatch(message, paymentPatterns);
  if (payment) {
    warnings.push({
      type: 'payment',
      title: 'Unusual payment request',
      explanation:
        'Unexpected requests for money, gift cards, wire transfers, or cryptocurrency are common scam warning signs.',
      ...payment,
    });
  }

  for (const match of message.matchAll(/https?:\/\/[^\s]+|www\.[^\s]+/gi)) {
    // shortcut: terminal punctuation is treated as prose; use a fuller parser if real URLs require it.
    const rawUrl = match[0].replace(/[.,!?;:)\]}'"]+$/, '');
    const normalized = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    try {
      const hostname = new URL(normalized).hostname.replace(/^www\./, '').toLowerCase();
      if (shortenerHosts.has(hostname)) {
        warnings.push({
          type: 'link',
          title: 'Shortened link',
          explanation:
            'Shortened links can hide the real destination. Avoid opening the link when you are not sure who sent it.',
          matchedText: rawUrl,
          start: match.index!,
          end: match.index! + rawUrl.length,
        });
      }
    } catch {
      // Invalid URLs are ignored in this first version.
    }
  }

  return warnings;
}
