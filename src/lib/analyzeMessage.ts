export type WarningType = 'urgency' | 'credentials' | 'payment' | 'link' | 'impersonation' | 'secrecy' | 'remote_access' | 'upfront_fee' | 'fake_check' | 'investment' | 'extortion';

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
  /\bact\s+now\b/gi,
  /\bimmediately\b/gi,
  /\burgent(?:ly)?\b/gi,
  /\bwithin\s+24\s+hours\b/gi,
  /\baccount\s+(?:will\s+be|is)\s+(?:closed|locked|suspended)\b/gi,
];

const credentialPatterns = [
  /\bpasswords?\b/gi,
  /\bverification\s+codes?\b/gi,
  /\bsocial\s+security\b/gi,
  /\bssn\b/gi,
  /\bconfirm\s+your\s+identity\b/gi,
  /\blogin\s+information\b/gi,
  /\b(?:share|send|reveal)\s+(?:(?:your|the)\s+)?(?:seed|recovery)\s+phrase\b/gi,
  /\bone-time passcode\b/gi,
];

// Scope common non-disclosure advice to its own clause, including lists of credentials.
const credentialAdvice = /\b(?:never(?:\s+ever)?|(?:do|should|must|will)\s+not|(?:don|shouldn|mustn|won)['’]t|avoid)\s+(?:shar(?:e|ing)|send(?:ing)?|reply(?:ing)?|giv(?:e|ing)|provid(?:e|ing)|reveal(?:ing)?|disclos(?:e|ing)|enter(?:ing)?|confirm(?:ing)?|ask(?:ing)?|request(?:ing)?)\b(?:(?![.!?;:—]|\b(?:but|however|instead|then)\b|(?:\b(?:and|or)\s+|[,\r\n]\s*)(?:please\s+)?(?:reply|send|share|provide|give|reveal|enter|confirm)\b)[\s\S])*/gi;

const paymentPatterns = [
  /\bgift\s+cards?\b/gi,
  /\bwire\s+transfers?\b/gi,
  /\bsend\s+money\b/gi,
  /\bpayment\s+required\b/gi,
  /\bpay\s+immediately\b/gi,
  /\bcrypto(?:currency|currencies)?\b/gi,
];

const shortenerHosts = new Set(['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly']);
// Read the whole address, including ordinary hosts, so a path or query cannot be mistaken for a shortener.
const urlCandidates = /(?<![\p{L}\p{N}_@.。．｡\/\\%+=-])(?:https?:\/\/[^\s<>"“”]+|(?:[a-z0-9-]+[.。．｡])+[a-z]{2,}(?![\p{L}\p{N}_@-]|[.。．｡][\p{L}\p{N}_-])(?:[/:?#][^\s<>"“”]*)?)/giu;

type TextRange = Pick<Warning, 'start' | 'end'>;

function firstMatch(message: string, patterns: RegExp[], excluded: TextRange[] = []): (TextRange & { matchedText: string }) | null {
  for (const pattern of patterns) {
    for (const { 0: matchedText, index: start } of message.matchAll(pattern)) {
      const end = start + matchedText.length;
      if (!excluded.some((range) => start >= range.start && end <= range.end)) {
        return { matchedText, start, end };
      }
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
        'Pressure or threats can rush you into acting before you check the request. A deadline alone does not prove a scam; pause and verify through a contact method you already trust.',
      ...urgency,
    });
  }

  const advice = Array.from(message.matchAll(credentialAdvice), ({ 0: matchedText, index: start }) => ({
    start, end: start + matchedText.length,
  }));
  const credentials = firstMatch(message, credentialPatterns, advice);
  if (credentials) {
    warnings.push({
      type: 'credentials',
      title: 'Request for sensitive information',
      explanation:
        'This text mentions passwords, codes, or identity information. Sharing them can let someone access your account or misuse your identity. A security reminder may also use these words; check whether it actually asks you to share them.',
      ...credentials,
    });
  }

  const payment = firstMatch(message, paymentPatterns);
  if (payment) {
    warnings.push({
      type: 'payment',
      title: 'Unusual payment request',
      explanation:
        'These payment terms deserve a closer look. Gift-card numbers, wire transfers, and cryptocurrency can be hard to recover once sent. Mentioning a payment method alone does not prove fraud; verify who is asking and why.',
      ...payment,
    });
  }

  // shortcut: local rules match wording, not intent; use contextual evaluation before broadening these patterns.
  const extraRules: { type: WarningType; title: string; patterns: RegExp[]; explanation: string }[] = [
    { type: 'secrecy', title: 'Pressure to keep a request secret', patterns: [/\bkeep (?:this|it) (?:between us|secret)\b/gi, /\bdo not tell (?:anyone|your bank|your family)\b/gi, /\bdon['’]t tell (?:anyone|your bank|your family)\b/gi], explanation: 'Secrecy can isolate you from people who could help check a request. Privacy can be legitimate, but pressure to hide a payment or avoid your bank deserves caution.' },
    { type: 'remote_access', title: 'Request for device access', patterns: [/\b(?:give|grant|allow) (?:me |us |them )?remote access\b/gi, /\b(?:install|download) (?:AnyDesk|TeamViewer|remote[- ]access (?:software|apps?))\b/gi, /\b(?:disable|turn off) (?:your )?(?:antivirus|security software)\b/gi], explanation: 'Remote access or disabling security can let someone view private information or control your device. These tools have legitimate uses; an unexpected request needs independent verification first.' },
    { type: 'upfront_fee', title: 'Paying before receiving a benefit', patterns: [/\bpay (?:a |the )?(?:fee|tax|deposit|money) to (?:claim|unlock|receive|start|recover)\b/gi, /\bpay (?:to get|for) (?:a |the )?job\b/gi], explanation: 'Paying first to get a job, prize, earnings, or recovered funds can be a way to take your money without delivering the promised benefit. Verify the offer independently before paying.' },
    { type: 'fake_check', title: 'Deposit a check and forward money', patterns: [/\bdeposit (?:this|the|a) (?:check|cheque)\b[\s\S]{0,100}?\b(?:send|return|wire) (?:back |the |some |any )?(?:money|difference|remainder|balance)\b/gi], explanation: 'A deposited check can appear available before the bank discovers it is fake. If you forward money and the check is reversed, you may owe the bank. Check with your bank before moving any funds.' },
    { type: 'investment', title: 'Promise of guaranteed returns', patterns: [/\bguaranteed (?:profits?|returns?|income)\b/gi, /\brisk[- ]free investments?\b/gi], explanation: 'Promises of guaranteed profits or risk-free investing hide the possibility of loss. A convincing website or displayed account balance does not verify an investment or show that you can withdraw the money.' },
  ];
  for (const { patterns, ...rule } of extraRules) {
    const match = firstMatch(message, patterns);
    if (match) warnings.push({ ...rule, ...match });
  }

  for (const match of message.matchAll(urlCandidates)) {
    // shortcut: terminal punctuation is treated as prose; use a fuller parser if real URLs require it.
    const rawUrl = match[0].replace(/[.,!?;:)\]}'"’]+$/, '');
    const normalized = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    try {
      const hostname = new URL(normalized).hostname.replace(/^www\./, '').toLowerCase();
      if (shortenerHosts.has(hostname)) {
        warnings.push({
          type: 'link',
          title: 'Shortened link',
          explanation:
            'This shortened address hides the destination in the message. That does not prove it is harmful, but you cannot judge the destination from this text. Open a trusted app or type a known website address instead.',
          matchedText: rawUrl,
          start: match.index,
          end: match.index + rawUrl.length,
        });
      }
    } catch {
      // Invalid URLs are ignored in this first version.
    }
  }

  return warnings;
}

export function saferNextStep(warnings: Warning[]): string {
  const has = (type: WarningType) => warnings.some((warning) => warning.type === type);
  if (has('extortion')) return 'Do not pay or send more intimate material in response to threats. Preserve messages and account details, not intimate images, and seek trusted support and platform or law-enforcement reporting. If you are in immediate physical danger, contact local emergency services. Payment cannot guarantee deletion or silence.';
  if (has('remote_access')) return 'Do not install software, run commands, or grant device access at this sender’s request. If you need technical help, contact support through an app, website, or number you already trust.';
  if (has('fake_check')) return 'Do not forward, spend, or return money from the check. Contact your bank using its official app or the number on your card and explain the request. An available balance does not establish that the check is genuine.';
  if (has('credentials')) return 'Do not reply with passwords or verification codes, approve an unexpected login, or share recovery phrases. Do not enter identity details through a message link. Open the service’s trusted app or known website yourself to check your account.';
  if (has('upfront_fee')) return 'Pause the payment. Verify the job, prize, or recovery offer through contact information you find independently. Do not pay to unlock earnings or send another fee to recover money.';
  if (has('investment')) return 'Do not invest or pay a withdrawal fee based on this message. Check the firm and the person independently through your financial regulator; do not rely on the sender’s links, testimonials, or account screenshots.';
  if (has('payment')) return 'Pause before paying or sending gift-card numbers. Confirm the purpose and recipient through a number you already have or the organization’s official app. Do not move money to a “safe account” at a caller’s direction.';
  if (has('secrecy')) return 'Pause the conversation and talk with someone you trust. Verify any money request with the person using a number you already have, even if the sender says to keep it secret.';
  if (has('link')) return 'Leave the message’s link unopened. Open the organization’s trusted app or type its known website address yourself to check for the claimed issue. Do not use a phone number supplied in the message to verify it.';
  return 'Pause before responding. Contact the person or organization through a number you already have, a trusted app, or a known website. Do not use the message’s links or contact details to verify itself, or send money or sensitive information while unsure.';
}
