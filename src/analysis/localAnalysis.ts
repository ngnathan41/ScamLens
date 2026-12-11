import type { Warning, WarningType } from './types';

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

// shortcut: this covers common English disguises, not every Unicode confusable or language.
const lookalikes: Record<string, string> = {
  'а': 'a', 'А': 'A', 'е': 'e', 'Е': 'E', 'о': 'o', 'О': 'O',
  'р': 'p', 'Р': 'P', 'с': 'c', 'С': 'C', 'х': 'x', 'Х': 'X',
  'у': 'y', 'і': 'i', 'І': 'I', 'ј': 'j', 'ѕ': 's', 'Ѕ': 'S',
  'α': 'a', 'Α': 'A', 'ο': 'o', 'Ο': 'O', 'ρ': 'p', 'Ρ': 'P',
  'Ι': 'I', 'Ε': 'E', 'Χ': 'X', 'Υ': 'Y', 'Τ': 'T',
};
const digitLetters: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't' };

const invisible = /[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/u;

function matchingText(source: string, separator: string) {
  let text = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let offset = 0;
  for (const character of source) {
    const end = offset + character.length;
    const folded = invisible.test(character) ? separator : character.normalize('NFKD').replace(/\p{M}/gu, '');
    if (!folded && ends.length) ends[ends.length - 1] = end;
    for (let index = 0; index < folded.length; index++) {
      text += folded[index];
      starts.push(offset);
      ends.push(end);
    }
    offset = end;
  }
  // Only fold mixed English-looking tokens; leave numeric values and other scripts alone.
  text = text.replace(/[\p{L}\p{N}_]+/gu, token => /[a-z]/i.test(token)
    ? token.replace(/./gu, character => lookalikes[character] ?? digitLetters[character] ?? character)
    : token);
  function originalRange(match: RegExpMatchArray): TextRange {
    const start = match.index!;
    return { start: starts[start], end: ends[start + match[0].length - 1] };
  }
  return { text, originalRange };
}

export function analyzeMessage(message: string): Warning[] {
  // Invisible characters may separate words or split a single disguised word.
  const views = invisible.test(message)
    ? [matchingText(message, ' '), matchingText(message, '')]
    : [matchingText(message, '')];
  const warnings: Warning[] = [];

  function firstMatch(patterns: RegExp[], excluded: TextRange[] = []) {
    for (const pattern of patterns) {
      for (const { text, originalRange } of views) {
        for (const match of text.matchAll(pattern)) {
          const { start, end } = originalRange(match);
          if (!excluded.some(range => start >= range.start && end <= range.end)) {
            return { start, end, matchedText: message.slice(start, end) };
          }
        }
      }
    }
    return null;
  }

  const urgency = firstMatch(urgencyPatterns);
  if (urgency) {
    warnings.push({
      type: 'urgency',
      title: 'Pressure to act quickly',
      explanation:
        'A tight deadline can rush you into replying or paying. Take time to check the request using a phone number or website you already trust.',
      ...urgency,
    });
  }

  // Apply reminders across both views. If one view joins a clause boundary
  // (e.g. "but" with "send"), keep the shorter exclusion for that reminder.
  const reminders = new Map<number, TextRange>();
  for (const { text, originalRange } of views) {
    for (const match of text.matchAll(credentialAdvice)) {
      const range = originalRange(match);
      const previous = reminders.get(range.start);
      if (!previous || range.end < previous.end) reminders.set(range.start, range);
    }
  }
  const credentials = firstMatch(credentialPatterns, [...reminders.values()]);
  if (credentials) {
    warnings.push({
      type: 'credentials',
      title: 'Request for private information',
      explanation:
        'Check whether the message asks for a password, a sign-in code, or personal details. Someone could use that information to get into your account or pretend to be you.',
      ...credentials,
    });
  }

  const payment = firstMatch(paymentPatterns);
  if (payment) {
    warnings.push({
      type: 'payment',
      title: 'Unusual payment request',
      explanation:
        'Gift card payments, bank transfers, and digital money such as Bitcoin can be hard to get back. Check who is asking for money and why before you pay.',
      ...payment,
    });
  }

  // shortcut: local rules match wording, not intent; use contextual evaluation before broadening these patterns.
  const extraRules: { type: WarningType; title: string; patterns: RegExp[]; explanation: string }[] = [
    { type: 'secrecy', title: 'Pressure to keep a request secret', patterns: [/\bkeep (?:this|it) (?:between us|secret)\b/gi, /\bdo not tell (?:anyone|your bank|your family)\b/gi, /\bdon['’]t tell (?:anyone|your bank|your family)\b/gi], explanation: 'Someone may ask you to keep a payment secret so you won’t talk to a person who could help. Take a break and talk with someone you trust.' },
    { type: 'remote_access', title: 'Someone may want to control your phone or computer', patterns: [/\b(?:give|grant|allow) (?:me |us |them )?remote access\b/gi, /\b(?:install|download) (?:AnyDesk|TeamViewer|remote[- ]access (?:software|apps?))\b/gi, /\b(?:disable|turn off) (?:your )?(?:antivirus|security software)\b/gi], explanation: 'An app that lets someone control your phone or computer can also let them see your private information. Check with a person or support team you already trust before giving access.' },
    { type: 'upfront_fee', title: 'Asked to pay first', patterns: [/\bpay (?:a |the )?(?:fee|tax|deposit|money) to (?:claim|unlock|receive|start|recover)\b/gi, /\bpay (?:to get|for) (?:a |the )?job\b/gi], explanation: 'Someone may ask you to pay to get a job, a prize, or money you lost. They could keep the payment and give you nothing.' },
    { type: 'fake_check', title: 'Deposit a check and forward money', patterns: [/\bdeposit (?:this|the|a) (?:check|cheque)\b[\s\S]{0,100}?\b(?:send|return|wire) (?:back |the |some |any )?(?:money|difference|remainder|balance)\b/gi], explanation: 'Money from a check can show up in your account before the bank finds out the check is fake. If you send any of that money, you may have to pay it back to the bank.' },
    { type: 'investment', title: 'Promise of guaranteed returns', patterns: [/\bguaranteed (?:profits?|returns?|income)\b/gi, /\brisk[- ]free investments?\b/gi], explanation: 'You can lose money on an investment even when the sender promises a profit. A website may show money that you can’t actually take out.' },
  ];
  for (const { patterns, ...rule } of extraRules) {
    const match = firstMatch(patterns);
    if (match) warnings.push({ ...rule, ...match });
  }

  // URL identity must be checked against the original address, never a folded lookalike.
  for (const match of message.matchAll(urlCandidates)) {
    // shortcut: terminal punctuation is treated as prose; use a fuller parser if real URLs require it.
    const rawUrl = match[0].replace(/[.,!?;:)\]}'"’]+$/, '');
    const normalized = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    try {
      const hostname = new URL(normalized).hostname.replace(/^www\./, '').toLowerCase();
      if (shortenerHosts.has(hostname)) {
        warnings.push({
          type: 'link',
          title: 'Link hides the website address',
          explanation:
            'You can’t tell which website will open from this link. To check the request, open the app or website you normally use.',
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
  if (has('remote_access')) return 'Do not install apps, type commands, or let the sender control your phone or computer. If you need help, use a support number or website you already trust.';
  if (has('fake_check')) return 'Do not forward, spend, or return money from the check. Contact your bank using its official app or the number on your card and explain the request. The check can still be fake even if the money shows up in your account.';
  if (has('credentials')) return 'Do not share passwords, sign-in codes, or backup words (recovery phrases). Only approve a sign-in you started. To check your account, use the app or website you normally use. Leave any links in the message unopened.';
  if (has('upfront_fee')) return 'Pause the payment. Check the offer using a phone number or website you find yourself. Do not pay to unlock earnings or send another fee to recover money.';
  if (has('investment')) return 'Do not invest or pay a withdrawal fee based on this message. Ask the agency that oversees investments where you live how to check the company and the person. Use contact details you find yourself.';
  if (has('payment')) return 'Pause before paying or sending gift-card numbers. Use a phone number you already have or the organization’s official app to check who wants the money and why. Do not move money to a “safe account” because a caller tells you to.';
  if (has('secrecy')) return 'Pause the conversation and talk with someone you trust. If someone asks for money, call the person at a number you already have, even if the sender says to keep it secret.';
  if (has('link')) return 'Leave the message’s link unopened. Open the organization’s app or website you normally use to check the request. If you call, use a number you already trust.';
  return 'Pause before responding. Contact the person or organization through a number you already have, a trusted app, or a known website. Leave links in the message unopened. Wait until you’re sure before sending money or sharing private details.';
}
