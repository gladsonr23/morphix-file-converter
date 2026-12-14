import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { AppSettings, HistoryEntry } from '../shared/contracts';

interface PersistedData {
  settings: AppSettings;
  history: HistoryEntry[];
}

export class JsonAppStorage {
  private data: PersistedData;

  constructor(
    private readonly filePath: string,
    defaultSettings: AppSettings,
  ) {
    this.data = this.read(defaultSettings);
  }

  getSettings(): AppSettings {
    return { ...this.data.settings };
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    const next = { ...this.data.settings };
    if (typeof patch.outputFolder === 'string' && patch.outputFolder.trim()) {
      next.outputFolder = patch.outputFolder.trim();
    }
    if (typeof patch.filenameTemplate === 'string') {
      next.filenameTemplate = patch.filenameTemplate.trim() || '{name}_{date}';
    }
    if (typeof patch.launchOnStartup === 'boolean') {
      next.launchOnStartup = patch.launchOnStartup;
    }
    this.data.settings = next;
    this.persist();
    return this.getSettings();
  }

  getHistory(): HistoryEntry[] {
    return [...this.data.history].sort((a, b) => b.date.localeCompare(a.date));
  }

  addHistory(entry: HistoryEntry) {
    this.data.history.unshift(entry);
    this.persist();
  }

  deleteHistoryEntry(id: string) {
    this.data.history = this.data.history.filter((entry) => entry.id !== id);
    this.persist();
  }

  clearHistory() {
    this.data.history = [];
    this.persist();
  }

  private read(defaultSettings: AppSettings): PersistedData {
    if (!existsSync(this.filePath)) {
      return { settings: { ...defaultSettings }, history: [] };
    }
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as Partial<PersistedData>;
      return {
        settings: {
          ...defaultSettings,
          ...(parsed.settings ?? {}),
          filenameTemplate: parsed.settings?.filenameTemplate || defaultSettings.filenameTemplate,
        },
        history: Array.isArray(parsed.history) ? parsed.history : [],
      };
    } catch {
      return { settings: { ...defaultSettings }, history: [] };
    }
  }

  private persist() {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.tmp`;
    writeFileSync(temporaryPath, JSON.stringify(this.data, null, 2), 'utf8');
    renameSync(temporaryPath, this.filePath);
  }
}
