# ScamLens

ScamLens helps users understand suspicious text messages and emails. It identifies a limited set of warning signs, connects them to message evidence, explains them in plain language, and suggests a safer next step. It does not establish whether a message is legitimate.

## Prototype functionality

- Check pasted text without an account.
- Check selected urgency, sensitive-information, payment, and shortened-link patterns locally.
- Optionally send corrected message text to DeepSeek Flash for contextual warnings and a reviewed safer next step. Cloud analysis requires explicit selection before Check; local-only use remains the default.
- Highlight exact matched evidence in the analyzed message and quote it in warning cards. Submitted HTML stays literal and message URLs are not clickable.
- Clear previous results when input or its source changes so they cannot be mistaken for a check of new text.
- Show warning-specific local advice and optional recovery steps for payments, exposed accounts, identity information, or device access. See [research and limitations](docs/warning-guidance-research.md).
- Try three examples covering urgent account credentials, a gift-card request, and no matching warnings.
- Explain that no matching warnings does not prove safety, and suggest contacting the sender through a trusted method.
- Choose a PNG, JPEG, or WebP screenshot and extract English text locally. Review and correct the extracted text before explicitly checking it.
- See recognition progress, cancel extraction, and retry. Files must be nonempty, at most 10 MiB, and no more than 16 million pixels. Invalid files preserve the existing draft.
- Use labeled controls, visible keyboard focus, readable text, and a responsive layout. Accessibility acceptance requires documented keyboard, text-resizing, contrast, and Lighthouse checks.

The app uses React, TypeScript, Vite, and Vitest. Local rule analysis and OCR run in the browser. Optional cloud analysis uses a small local Node server to call DeepSeek; no ScamLens account is required.

## Run locally

Use Node.js 22.22.2+ (22.x), 24.15+ (24.x), or 26+. The DOM test dependency sets this minimum. Install and start the development server:

```bash
npm install
npm run dev
```

Open the loopback URL printed by the server. It serves the interface and `/api/analyze` on one origin. Local checks and OCR work without an API key. Cloud analysis also requires available DeepSeek API credit; a valid key alone is not sufficient.

To enable optional cloud analysis, copy `.env.example` to `.env` and set `DEEPSEEK_API_KEY` locally, then restart the server. `.env` is ignored by Git. Never put the key in a `VITE_*` variable, source code, screenshots or chat. No browser API-key field is provided.

```bash
cp -n .env.example .env
# Edit .env locally to add the key, then restart npm run dev.
```

Choose the cloud-analysis checkbox and select **Check message** to send the current corrected text. Selecting the checkbox, typing, choosing an example and finishing OCR do not send analysis requests. Failed/unavailable cloud analysis produces clearly labeled limited local-rule results; it never silently retries a provider request.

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

## Screenshot text recognition

Select a screenshot using the file control. When text recognition succeeds, the screenshot and extracted text replace the current message. Cancelling or failing to read the screenshot preserves the current message and any results. Recognition can take several seconds while the browser loads the engine and English model. Cancel stops the active job; a 90-second timeout covers validation, engine startup, and recognition. After extraction, compare the preview and editable text, correct errors, then select **Check message**. No analysis runs automatically.

Tesseract.js and the pinned English model are installed through npm. The preparation script runs before `npm run dev` and `npm run build`, copying the worker, engine variants, model, and license notices to generated `public/ocr/` assets. These files are served from the app's own origin, including when deployed below a base path; generated assets are ignored by Git and recreated from the lockfile. Deploy the entire `dist/` output, including its `ocr/` folder. Do not deploy only the JavaScript/CSS bundle.

The selected image is processed locally and is not sent to an OCR server or DeepSeek. Local-only checks keep message text in the browser. Choosing cloud analysis sends the corrected message text through the local server to DeepSeek. The application does not keep a message history, log message bodies, or enable Tesseract's IndexedDB language cache. Static engine/model files may be retained by the normal browser HTTP cache. Clear removes the current image, text, and results from the interface. Cancellation stops waiting and aborts the request, but cannot recall text already sent or guarantee that the provider did not bill the call.

DeepSeek's provider-side data handling is separate from the app's memory-only behavior. Do not assume zero retention or no training from this implementation. Start evaluations with fictional or redacted messages and review provider terms before collecting real user messages.

English OCR works best with clear, upright, readable screenshots. Blurry, rotated, low-contrast, or unusually formatted images can produce wrong text or no text. Hidden link destinations cannot be recovered from a picture. PDF, SVG, GIF, and other formats are not supported in this version. Use pasted text if recognition fails.

## DeepSeek integration

The server calls `https://api.deepseek.com/responses` using `deepseek-flash`, the official alias currently served by DeepSeek-V4.1-Flash-1017 (verified October 27, 2026). The alias may change as the provider updates it. It requests schema output, disables thinking for this initial implementation, limits output to 1,200 tokens, and provides no tools or link-fetching capability. No SDK/framework is needed for native HTTP/fetch.

Cloud input is limited to 8,000 UTF-16 code units and a 40 KiB request body; the existing local check does not truncate longer messages. The local server allows one active provider call and ten accepted analysis requests per minute across the process, with no automatic retries. These are single-process prototype limits, not a distributed production budget system. The server deadline is 20 seconds and the client deadline is 25 seconds, including response-body reading.

The model returns at most five warning quotes and explanations plus an action identifier. The server checks categories, lengths, exact quote occurrences and offsets, and maps actions to reviewed static guidance. Unusable model output triggers local fallback. This checks output structure/evidence placement, not whether the explanation is semantically correct. Model output remains untrusted plain text and supplied message links stay inert. No result proves safety or authenticates a sender.

Tests use fake keys and mocked provider responses; they do not spend API credit. A live fictional-message smoke test must be run deliberately after configuring the key. Model evaluation against labeled legitimate/suspicious messages and participant comprehension remains future work.

See [the reviewed integration plan](docs/deepseek-integration-plan.md), [verification and review results](docs/deepseek-review-and-verification.md), [DeepSeek model/pricing documentation](https://api-docs.deepseek.com/quick_start/pricing/), [Responses reference](https://api-docs.deepseek.com/api/create-response/), and [Open Platform terms](https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html).

## Limits and next steps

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

Cloud analysis supports eleven categories: urgency, sensitive information/account control, payment/money movement, link/attachment/QR requests, possible impersonation, secrecy, device control/command execution, upfront fees, check-forwarding, investment/earnings promises, and extortion. Categories describe reasons to verify a request, not authenticated fraud verdicts. Local fallback remains a narrower wording-based check; extortion is contextual cloud analysis only.

Reviewed actions distinguish changed payees, actual receipt/refunds, purchase authorization, money/parcel forwarding, physical collection, app/device authorization, wallet permissions and extortion support. Check advice requires an explicit check. Relationship manipulation and protection bypass remain context within existing groups rather than additional labels. No link inspection, permission inspection, history collection or sender authentication was added.
