export type ConversionStatus = 'Done' | 'Failed';

export interface AppSettings {
  outputFolder: string;
  filenameTemplate: string;
  launchOnStartup: boolean;
}

export interface HistoryEntry {
  id: string;
  fileName: string;
  inputPath: string;
  fromFormat: string;
  toFormat: string;
  date: string;
  outputPath: string | null;
  outputSizeBytes: number;
  status: ConversionStatus;
  errorMessage?: string;
}

export interface ConversionRequest {
  inputPath: string;
  targetFormat: string;
}

export interface MorphixApi {
  getPathForFile(file: File): string;
  setWidgetExpanded(expanded: boolean, size: number): Promise<void>;
  moveWidgetBy(deltaX: number, deltaY: number): void;
  openMainWindow(): Promise<void>;
  convert(request: ConversionRequest): Promise<HistoryEntry>;
  getHistory(): Promise<HistoryEntry[]>;
  deleteHistoryEntry(id: string): Promise<void>;
  clearHistory(): Promise<void>;
  onHistoryChanged(callback: () => void): () => void;
  getSettings(): Promise<AppSettings>;
  updateSettings(settings: Partial<AppSettings>): Promise<AppSettings>;
  chooseOutputFolder(): Promise<AppSettings | null>;
  openFile(path: string): Promise<void>;
  showInFolder(path: string): Promise<void>;
}
