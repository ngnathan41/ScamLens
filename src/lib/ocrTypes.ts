export interface OcrProgress {
  stage: string;
  percent?: number;
}

export interface OcrRequest {
  file: File;
  assets: { workerPath: string; corePath: string; langPath: string };
}

export type OcrResponse =
  | { type: 'progress'; progress: OcrProgress }
  | { type: 'success'; text: string }
  | { type: 'error'; message: string };
