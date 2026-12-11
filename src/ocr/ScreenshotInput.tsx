import type { RefObject } from 'react';
import type { OcrProgress } from './ocrTypes';

interface ScreenshotInputProps {
  busy: boolean;
  progress: OcrProgress | null;
  ocrError: string;
  cancelButton: RefObject<HTMLButtonElement>;
  onCancel: () => void;
}

export default function ScreenshotInput({
  busy, progress, ocrError, cancelButton, onCancel,
}: ScreenshotInputProps) {
  return (
    <div className="screenshot-input">
      <p id="screenshot-formats" className="supporting-text">Screenshots: PNG, JPG, or WebP with English text, up to 10 MiB.</p>
      {busy && (
        <div className="ocr-progress">
          <label htmlFor="ocr-progress">{progress?.stage ?? 'Reading screenshot'}</label>
          <progress id="ocr-progress" max={100} value={progress?.percent} />
          <button ref={cancelButton} type="button" className="secondary" onClick={onCancel}>Stop reading screenshot</button>
        </div>
      )}
      <p id="screenshot-error" className="ocr-error" role="alert">{ocrError}</p>
    </div>
  );
}
