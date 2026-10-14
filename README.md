# ScamLens

ScamLens is a small web app that helps users understand suspicious text messages and emails. Instead of labeling a message as simply "safe" or "scam," it points out possible warning signs, explains them in plain language, and suggests a safer next step.

## Current starter functionality

- Paste a message and run a local check.
- Detect a small first set of warning patterns:
  - urgency / pressure language
  - requests for credentials or personal information
  - unusual payment requests
  - common shortened links
- Explain each matched warning in plain language.
- Show an uncertainty message when nothing matches instead of claiming the message is safe.
- Accessible keyboard-friendly UI with large controls and readable layout.
- Unit tests for the message analyzer.

Screenshot OCR is intentionally **not** in the first commit. It is the next planned feature so the team can add it without mixing too many moving pieces into the initial setup.

## Tech stack

- React
- TypeScript
- Vite
- Vitest

The project currently runs entirely in the browser. It does not require accounts or a backend.

## Run locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`).

## Run tests

```bash
npm test
```

## Build production version

```bash
npm run build
```

## Suggested team workflow

1. Keep `main` stable.
2. Create a branch for each piece of work, for example:
   - `feature/screenshot-ocr`
   - `feature/domain-rules`
   - `feature/results-ui`
3. Push the branch and open a pull request.
4. Have at least one teammate review before merging.
5. Use GitHub Issues for tasks and bugs.

## Project scope

### In scope
- Text input
- Screenshot input and editable OCR text (next phase)
- Explainable warning rules
- Link/domain checks
- Clear uncertainty language
- Accessibility and usability testing

### Out of scope
- Reading a user's inbox automatically
- Automatically blocking messages
- Guaranteeing that a message is safe
- Opening suspicious links to investigate them
- Detecting every type of online fraud

## Team

- Ivan Lopez
- Y. Zakary Meradi
- Nathan Ng
- Miguel Moncada-Larrotiz
