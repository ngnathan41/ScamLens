# ScamLens

ScamLens helps users understand suspicious text messages and emails. It identifies a limited set of warning signs, connects them to message evidence, explains them in plain language, and suggests a safer next step. It does not establish whether a message is legitimate.

## Prototype functionality

- Check pasted text without an account.
- Recognize urgency, sensitive-information keywords, unusual-payment wording, and selected shortened-link hosts.
- Highlight exact matched evidence in the analyzed message and quote it in warning cards. Submitted HTML stays literal and message URLs are not clickable.
- Clear previous results when input or its source changes so they cannot be mistaken for a check of new text.
- Try three examples covering urgent account credentials, a gift-card request, and no matching warnings.
- Explain that no matching warnings does not prove safety, and suggest contacting the sender through a trusted method.
- Choose a PNG, JPEG, or WebP screenshot and extract English text locally. Review and correct the extracted text before explicitly checking it.
- See recognition progress, cancel extraction, and retry. Files must be nonempty, at most 10 MiB, and no more than 16 million pixels. Invalid files preserve the existing draft.
- Use labeled controls, visible keyboard focus, readable text, and a responsive layout. Accessibility acceptance requires documented keyboard, text-resizing, contrast, and Lighthouse checks.

The app uses React, TypeScript, Vite, and Vitest. Message analysis runs in the browser without a backend or required account.

## Run locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`).

```bash
npm test
npm run build
```

## Screenshot text recognition

Select a screenshot using the file control. Once it passes validation, it replaces the current message. Recognition can take several seconds while the browser loads the engine and English model. Cancel stops the active job; a 90-second timeout covers validation, engine startup, and recognition. After extraction, compare the preview and editable text, correct errors, then select **Check message**. No analysis runs automatically.

Tesseract.js and the pinned English model are installed through npm. The preparation script runs before `npm run dev` and `npm run build`, copying the worker, engine variants, model, and license notices to generated `public/ocr/` assets. These files are served from the app's own origin, including when deployed below a base path; generated assets are ignored by Git and recreated from the lockfile. Deploy the entire `dist/` output, including its `ocr/` folder. Do not deploy only the JavaScript/CSS bundle.

The selected image and recognized message stay in browser memory. The application does not send them to an OCR server, save a message history, or enable Tesseract's IndexedDB language cache. Static engine/model files may be retained by the normal browser HTTP cache. Clear removes the current image, text, and results from the interface.

English OCR works best with clear, upright, readable screenshots. Blurry, rotated, low-contrast, or unusually formatted images can produce wrong text or no text. Hidden link destinations cannot be recovered from a picture. PDF, SVG, GIF, and other formats are not supported in this version. Use pasted text if recognition fails.

## Limits and next steps

Rules recognize only selected English patterns. They can flag legitimate wording such as “Never share your password” and miss suspicious messages that use other wording. Keyword warnings are reasons for caution, not findings of fraud. Only returned matches are highlighted; keyword categories return one match each, and recognized shortened URLs produce their own warnings. General domain mismatch and impersonation detection are not implemented. ScamLens does not visit links or recover hidden destinations from screenshots.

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
