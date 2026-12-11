import type titles from '../../shared/warningTitles.json';

export type WarningType = keyof typeof titles;

export interface Warning {
  type: WarningType;
  title: string;
  explanation: string;
  matchedText: string;
  // UTF-16 offsets into the original message; end is exclusive.
  start: number;
  end: number;
}

export interface AnalysisResult {
  message: string;
  warnings: Warning[];
  source: 'local' | 'deepseek';
  nextStep: string;
  fallback?: string;
}
