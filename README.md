# ScamLens

ScamLens helps users understand suspicious text messages and emails. It identifies a limited set of warning signs, connects them to message evidence, explains them in plain language, and suggests a safer next step. It does not establish whether a message is legitimate.

## How to check a message

1. Under **Add your message**, paste the text or choose **Use a screenshot**. If you use a screenshot, compare it with the extracted text and fix any mistakes.
2. Choose **Check message**, then **Read the warning signs**. A scam can slip through even when there are no warnings.
3. Under **Take a safer next step**, read the advice for your message.

To practice, choose **Try an example** above the checklist, then choose **Check message**.

By default, ScamLens checks messages and reads screenshots on your device. **Use AI to check this message** turns on DeepSeek for both. Choosing a screenshot sends the whole image to DeepSeek, an outside AI service. Choosing **Check message** sends the current text. Clearing the message or loading an example turns AI off. Correcting extracted text or stopping a check keeps the current selection.

## Prototype functionality

- Check pasted text without an account.
- Check selected urgency, sensitive-information, payment, and shortened-link patterns locally.
- Optionally send corrected message text to DeepSeek Flash for contextual warnings and a reviewed safer next step. Cloud analysis requires explicit selection before Check; local-only use remains the default.
- Highlight exact matched evidence in the analyzed message and quote it in warning cards. Submitted HTML stays literal and message URLs are not clickable.
- Clear previous results when input or its source changes so they cannot be mistaken for a check of new text.
- Show warning-specific local advice and optional recovery steps for payments, exposed accounts, identity information, or device access. See [limits and next steps](#limits-and-next-steps).
- Try three examples covering urgent account credentials, a gift-card request, and no matching warnings.
- Explain that no matching warnings does not prove safety, and suggest contacting the sender through a trusted method.
- Choose a PNG, JPEG, or WebP screenshot and extract English text locally or opt into DeepSeek cloud OCR. Review and correct the extracted text before explicitly checking it.
- See recognition progress, cancel extraction, and retry. Files must be nonempty, at most 10 MiB, and no more than 16 million pixels. Invalid files preserve the existing draft.
- Use labeled controls, visible keyboard focus, readable text, and a responsive layout. Accessibility acceptance requires documented keyboard, text-resizing, contrast, and Lighthouse checks.

The app uses React, TypeScript, Vite, and Vitest. Local rule analysis and OCR run in the browser. Optional cloud analysis and cloud OCR use a small local Node server to call DeepSeek; no ScamLens account is required.

## Run locally

Use Node.js 22.22.2+ (22.x), 24.15+ (24.x), or 26+. The DOM test dependency sets this minimum. Install and start the development server:

```bash
npm install
npm run dev
```

Open the loopback URL printed by the server. It serves the interface, `/api/analyze`, and `/api/ocr` on one origin. Local checks and local OCR work without an API key. Cloud analysis also requires available DeepSeek API credit; a valid key alone is not sufficient.

To enable optional cloud analysis or DeepSeek OCR, copy `.env.example` to `.env` and set `DEEPSEEK_API_KEY` locally, then restart the server. `.env` is ignored by Git. Never put the key in a `VITE_*` variable, source code, screenshots or chat. No browser API-key field is provided.

```bash
cp -n .env.example .env
# Edit .env locally to add the key, then restart npm run dev.
```

Select **Use AI to check this message**, then choose **Check message** to send the current corrected text. Selecting the checkbox, typing, choosing an example and finishing OCR do not send analysis requests. Failed/unavailable cloud analysis produces clearly labeled limited local-rule results; it never silently retries a provider request.

For a production build running locally:

```bash
npm run build
npm start
```

`npm run preview` uses the same production server. Deploying only static `dist/` cannot provide cloud analysis. This server binds to loopback for a single-user prototype; it is not a publicly deployable paid API proxy. Public deployment needs a reviewed authentication, abuse-control, budget and HTTPS design. Do not expose the server by binding a public interface or forwarding its port.

```bash
npm test
npm run build
```

## Repository layout

| Path | What lives there |
| --- | --- |
| `src/App.tsx` | Coordinates the draft, screenshot, analysis, and focus. |
| `src/analysis/` | Local warning rules, the cloud analysis client, and evidence and results rendering. |
| `src/ocr/` | Screenshot controls, input validation, the local worker, and the cloud OCR client. |
| `shared/warningTitles.json` | Warning categories and cloud titles shared by the server and browser. |
| `server/` | Local HTTP entry point, API routes, static files, and DeepSeek adapters. |
| `scripts/prepare-ocr.mjs` | Generates local OCR assets under `public/ocr/`. |

Tests live next to the modules they cover. `src/App.test.tsx` exercises the browser workflow, and `server/app.test.mjs` exercises the local HTTP endpoints with mocked provider calls.

## Accessibility verification

ScamLens targets [WCAG 2.2 Level AA](https://www.w3.org/TR/WCAG22/). On December 11, 2026, Chrome testing of the production build confirmed that Tab moves from the message box to the shared AI checkbox and Space toggles it. Checking a local example focused the results heading. Clearing the message returned focus to the text box. Both clearing and choosing an example turned AI off.

At 320 CSS pixels, axe-core 4.14.1 reported no WCAG A or AA violations and the page had no horizontal overflow in six tested states. The initial screen used default text sizing. The AI-enabled screen, loaded example, warning results, expanded recovery help, and cleared form used a 200% root font size. No screenshots or messages were sent to DeepSeek.

Earlier December checks covered the previous OCR controls, including a radio group. Lighthouse 13.6.0 scored that version’s initial screen 100/100 on mobile and desktop. Recheck Lighthouse, contrast, and the full OCR workflow on the current interface before claiming acceptance. Screen-reader testing on real devices remains outstanding.

## Screenshot text recognition

Choose **Use a screenshot** to read an image on your device. To use cloud OCR, select **Use AI to check this message**, then choose **Send screenshot to DeepSeek**. Selecting the checkbox alone sends nothing. Choosing the file uploads the image through the local server to DeepSeek using `DEEPSEEK_API_KEY`. Both engines use the same file validation and review flow. Cloud failures preserve your draft. To retry on your device, turn off **Use AI to check this message** and choose the picture again; there is no automatic retry or fallback. When text recognition succeeds, the screenshot and extracted text replace the current message. Cancelling or failing to read the screenshot preserves the current message and any results. Recognition can take several seconds while the browser loads the engine and English model. Cancel stops the active job; a 90-second timeout covers validation, engine startup, and recognition. After extraction, compare the preview and editable text, correct errors, then select **Check message**. No analysis runs automatically.

Tesseract.js and the pinned English model are installed through npm. The preparation script runs before `npm run dev` and `npm run build`, copying the worker, engine variants, model, and license notices to generated `public/ocr/` assets. These files are served from the app's own origin, including when deployed below a base path; generated assets are ignored by Git and recreated from the lockfile. Deploy the entire `dist/` output, including its `ocr/` folder. Do not deploy only the JavaScript/CSS bundle.

With **Use AI to check this message** off, the image is processed locally. With it on, the image is sent to DeepSeek for recognition. The image and OCR response are held in memory by the local server, without application logging or storage. Local-only checks keep message text in the browser. Choosing cloud analysis sends the corrected message text through the local server to DeepSeek. The application does not keep a message history, log message bodies, or enable Tesseract's IndexedDB language cache. Static engine/model files may be retained by the normal browser HTTP cache. Clear removes the current image, text, and results from the interface. Cancellation stops waiting and aborts the request, but cannot recall text or images already sent or guarantee that the provider did not bill the call. DeepSeek OCR may continue recognition and bill it after disconnection.

DeepSeek's provider-side data handling is separate from the app's memory-only behavior. Do not assume zero retention or no training from this implementation. Start evaluations with fictional or redacted messages and review provider terms before collecting real user messages.

English OCR works best with clear, upright, readable screenshots. Blurry, rotated, low-contrast, or unusually formatted images can produce wrong text or no text. Hidden link destinations cannot be recovered from a picture. PDF, SVG, GIF, and other formats are not supported in this version. Use pasted text if recognition fails.

## DeepSeek integration

### Optional cloud OCR

The server calls `https://api.deepseek.com/v1/tools/ocr` with a multipart image and `purpose=text_recognition`, using the existing server-only key. See the [official OCR guide](https://api-docs.deepseek.com/guides/ocr/) and [API reference](https://api-docs.deepseek.com/api/ocr/) (verified December 7, 2026). No new dependency is required. An API key with available credit is required for live use.

ScamLens keeps its PNG/JPEG/WebP and 10 MiB upload limits; the browser also enforces the existing 16-megapixel limit before uploading. The server checks the declared media type and image signature, limits the provider response to 64 KiB, requires a complete single-page result, and removes documented region/coordinate markers from the editable text. Incomplete or blank output is rejected. OCR shares the existing one-active-call and ten-calls-per-minute process limits with cloud analysis. The server OCR deadline is 80 seconds; the browser's existing 90-second deadline includes validation, upload, and response-body reading. The shorter prototype deadline can reject a slower provider job that continues remotely.

Tests mock provider requests and use fictional images; they do not upload screenshots or spend API credit. Live OCR accuracy and provider availability still need verification with a deliberately selected fictional or redacted screenshot.

### Message analysis

The server calls `https://api.deepseek.com/responses` using `deepseek-flash`, the official alias currently served by DeepSeek-V4.1-Flash-1017 (verified October 27, 2026). The alias may change as the provider updates it. It requests schema output, disables thinking for this initial implementation, limits output to 1,200 tokens, and provides no tools or link-fetching capability. No SDK/framework is needed for native HTTP/fetch.

Cloud input is limited to 8,000 UTF-16 code units and a 40 KiB request body; the existing local check does not truncate longer messages. The local server allows one active provider call and ten accepted analysis requests per minute across the process, with no automatic retries. These are single-process prototype limits, not a distributed production budget system. The server deadline is 20 seconds and the client deadline is 25 seconds, including response-body reading.

The model returns at most five warning quotes and explanations plus an action identifier. The server checks categories, lengths, exact quote occurrences and offsets, and maps actions to reviewed static guidance. Empty findings receive general verification advice. Check-specific advice requires a fake-check warning that quotes “check” or “cheque”, and extortion advice requires an extortion warning. Unsupported selections for these two actions receive general verification advice. Unusable model output triggers local fallback. This checks output structure/evidence placement, not whether the explanation is semantically correct. Model output remains untrusted plain text and supplied message links stay inert. No result proves safety or authenticates a sender.

Tests use fake keys and mocked provider responses; they do not spend API credit. A live fictional-message smoke test must be run deliberately after configuring the key. Model evaluation against labeled legitimate/suspicious messages and participant comprehension remains future work.

See [DeepSeek model/pricing documentation](https://api-docs.deepseek.com/quick_start/pricing/), [Responses reference](https://api-docs.deepseek.com/api/create-response/), and [Open Platform terms](https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html).

## Limits and next steps

Local rules recognize selected English patterns and common disguised spellings. For matching only, the app folds compatibility letters (fullwidth/mathematical styles), accents and selected invisible controls, then maps a limited set of Greek/Cyrillic lookalikes and digit substitutions inside English-looking tokens. Every finding maps back to the original UTF-16 text; the editable draft, cloud input, and URL identity are not rewritten. Invisible controls are tested both as word boundaries and as gaps inside words. Negated security reminders apply across both interpretations. This is a bounded heuristic, not a complete Unicode confusable detector or multilingual classifier; other spellings can still evade it, and ordinary wording can still be flagged.

Unicode display tests cover literal markup, combining marks, joined/skin-tone/flag emojis, Hebrew/Arabic/CJK text, directional controls, original evidence offsets, and the complete input-to-highlight flow. Highlight spans expand to whole grapheme clusters using the native `Intl.Segmenter` API (modern browsers), while the stored evidence offsets stay exact. Directional controls are rendered as visible `[U+…]` markers in analysis text and quotes; regular RTL text and emoji joiners are preserved. See [W3C direction isolation guidance](https://www.w3.org/International/questions/qa-html-dir.en.html) and [native grapheme segmentation](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/Segmenter).

DeepSeek instructions explicitly cover digit substitutions, Unicode lookalikes, styled letters, combining marks, invisible separators, and bidirectional controls. They require original evidence quotes and forbid treating scripts/accents/emojis alone as suspicious. Contract tests use simulated provider replies; they do not establish the model’s live detection accuracy. Non-whitespace quote rewrites remain rejected, with local fallback as before. Multilingual messages and arbitrary obfuscation still require a labeled live-model evaluation before claiming support.

Rules recognize only selected English patterns. They can flag legitimate wording and miss suspicious messages that use other wording. Keyword warnings are reasons for caution, not findings of fraud. Only returned matches are highlighted; keyword categories return one match each, and recognized shortened URLs produce their own warnings. Deterministic domain mismatch checks are not implemented. Optional model-generated impersonation warnings are contextual suggestions, not sender authentication. ScamLens does not visit links or recover hidden destinations from screenshots.

Next, evaluate OCR with representative screenshots, improve detection using reviewed legitimate and suspicious messages, and add scoped domain checks. Evaluate the complete workflow with target users. A working extraction/correction flow does not establish R6's participant target by itself.

R1–R4 and R6 have participant acceptance targets that remain unverified until user sessions are performed. Automated code tests and a teammate's persona demo do not establish these targets. R5 requires keyboard operation, 200% text resizing, normal-text contrast of at least 4.5:1, and a Google Lighthouse accessibility score.

## Team workflow

Keep `main` stable, track work in GitHub Issues and Projects, and request a teammate's review before merging a pull request. Prioritize the complete input-to-explanation workflow and user evaluation before stretch features.

## Out of scope

- Automatic inbox access, message blocking, or message deletion.
- Saving a private message history or integrating bank, email, or phone accounts.
- Guaranteeing safety, detecting every fraud type, malware scanning, or opening suspicious links.
- Languages other than English in the first release.

## Team

- Ivan Lopez
- Y. Zakary Meradi
- Nathan Ng


## Expanded warning categories

Cloud analysis supports urgency, sensitive information/account control, payment/money movement, link/attachment/QR requests, possible impersonation, secrecy, device control/command execution, upfront fees, check-forwarding, investment/earnings promises, extortion, and other warning signs. The other warning sign category covers concrete concerns outside the named categories, including messages without a specific request. Each warning requires an exact quote and a contextual explanation. Extortion and other warning signs are evaluated by cloud analysis only.

Reviewed actions distinguish changed payees, actual receipt/refunds, purchase authorization, money/parcel forwarding, physical collection, app/device authorization, wallet permissions and extortion support. Check advice requires an explicit check. Relationship manipulation and protection bypass remain context within existing groups rather than additional labels. No link inspection, permission inspection, history collection or sender authentication was added.
