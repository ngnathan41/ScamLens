// Render direction-changing controls visibly without altering the underlying message or offsets.
export default function EvidenceText({ text }: { text: string }) {
  return <>{text.split(/([\p{Bidi_Control}])/u).map((part, index) =>
    /^[\p{Bidi_Control}]$/u.test(part)
      ? <bdi className="unicode-control" key={index}>[U+{part.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}]</bdi>
      : part,
  )}</>;
}
