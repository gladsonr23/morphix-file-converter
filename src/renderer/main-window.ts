import formatMap from './format-map.json';
import './main-window.css';
import type { ConversionStatus, HistoryEntry } from '../shared/contracts';

type CategoryName = keyof typeof formatMap.categories;
type Format = { extension: string; label: string };
type Category = { extensions: string[]; formats: Format[] };
type QueueStatus = 'Ready' | 'Converting' | ConversionStatus;
type QueueItem = {
  id: string;
  fileName: string;
  inputPath: string;
  sizeBytes: number;
  extension: string;
  category: CategoryName | null;
  formats: Format[];
  selectedFormat: string;
  status: QueueStatus;
  progress: number;
  outputPath: string | null;
  errorMessage?: string;
};

const categories = formatMap.categories as Record<CategoryName, Category>;
const navItems = Array.from(document.querySelectorAll<HTMLButtonElement>('.nav-item'));
const pageTitle = document.querySelector<HTMLElement>('#page-title')!;
const pageEyebrow = document.querySelector<HTMLElement>('#page-eyebrow')!;
const bulkControls = document.querySelector<HTMLElement>('#bulk-controls')!;
const bulkFormat = document.querySelector<HTMLSelectElement>('#bulk-format')!;
const convertAllButton = document.querySelector<HTMLButtonElement>('#convert-all')!;
const convertView = document.querySelector<HTMLElement>('#convert-view')!;
const historyView = document.querySelector<HTMLElement>('#history-view')!;
const settingsView = document.querySelector<HTMLElement>('#settings-view')!;
const dropZone = document.querySelector<HTMLElement>('#drop-zone')!;
const filePicker = document.querySelector<HTMLInputElement>('#file-picker')!;
const browseFilesButton = document.querySelector<HTMLButtonElement>('#browse-files')!;
const fileQueue = document.querySelector<HTMLElement>('#file-queue')!;
const queueCount = document.querySelector<HTMLElement>('#queue-count')!;
const clearQueueButton = document.querySelector<HTMLButtonElement>('#clear-queue')!;
const historySearch = document.querySelector<HTMLInputElement>('#history-search')!;
const historyStatus = document.querySelector<HTMLSelectElement>('#history-status')!;
const historyFormat = document.querySelector<HTMLSelectElement>('#history-format')!;
const historyList = document.querySelector<HTMLElement>('#history-list')!;
const clearHistoryButton = document.querySelector<HTMLButtonElement>('#clear-history')!;
const outputFolderText = document.querySelector<HTMLElement>('#output-folder')!;
const chooseFolderButton = document.querySelector<HTMLButtonElement>('#choose-folder')!;
const filenameTemplate = document.querySelector<HTMLInputElement>('#filename-template')!;
const filenamePreview = document.querySelector<HTMLElement>('#filename-preview')!;
const launchOnStartup = document.querySelector<HTMLInputElement>('#launch-on-startup')!;
const settingsFeedback = document.querySelector<HTMLElement>('#settings-feedback')!;

const queue: QueueItem[] = [];
let history: HistoryEntry[] = [];
let feedbackTimer: number | undefined;

const extensionAliases: Record<string, string> = { jpeg: 'jpg', tif: 'tiff' };

function canonicalExtension(extension: string) {
  const normalized = extension.toLowerCase().replace(/^\./, '');
  return extensionAliases[normalized] ?? normalized;
}

function getExtension(name: string) {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

function findCategory(extension: string): CategoryName | null {
  const canonical = canonicalExtension(extension);
  return (Object.entries(categories) as [CategoryName, Category][]).find(([, category]) =>
    category.extensions.some((candidate) => canonicalExtension(candidate) === canonical),
  )?.[0] ?? null;
}

function formatsFor(extension: string, category: CategoryName | null) {
  if (!category) return [];
  const ownFormat = canonicalExtension(extension);
  return categories[category].formats.filter(
    (format) => canonicalExtension(format.extension) !== ownFormat,
  );
}

function humanSize(bytes: number) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`;
}

function iconButton(title: string, markup: string, className = '') {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `icon-button ${className}`.trim();
  button.title = title;
  button.setAttribute('aria-label', title);
  button.innerHTML = markup;
  return button;
}

const removeIcon = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 6h12M8 6V4h4v2m3 0-.7 10H5.7L5 6m3 3v4m4-4v4"/></svg>';
const folderIcon = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.5 5.5h6l1.5 1.8h7.5v8.2h-15V5.5Z"/><path d="M2.5 8h15"/></svg>';
const openIcon = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M11 3.5h5.5V9M16.2 3.8 9 11M15 11v4.5a1 1 0 0 1-1 1H4.5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1H9"/></svg>';

function createFileIcon(extension: string) {
  const wrapper = document.createElement('div');
  wrapper.className = 'file-icon';
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 24 28');
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = '<path d="M5.5 1.5h8l5 5v18a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-21a2 2 0 0 1 2-2Z"/><path d="M13.5 1.75v5h4.75"/>';
  const badge = document.createElement('span');
  badge.textContent = (extension || 'FILE').slice(0, 4).toUpperCase();
  wrapper.append(icon, badge);
  return wrapper;
}

function statusLabel(status: QueueStatus) {
  return status;
}

function renderQueue() {
  queueCount.textContent = String(queue.length);
  clearQueueButton.disabled = queue.length === 0;
  fileQueue.replaceChildren();

  if (queue.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    const title = document.createElement('strong');
    title.textContent = 'Your queue is empty';
    const description = document.createElement('span');
    description.textContent = 'Drop files above or browse your computer to get started.';
    empty.append(title, description);
    fileQueue.append(empty);
    updateBulkFormats();
    return;
  }

  for (const item of queue) {
    const row = document.createElement('article');
    row.className = 'queue-item';
    row.dataset.id = item.id;

    const fileSummary = document.createElement('div');
    fileSummary.className = 'file-summary';
    const fileText = document.createElement('div');
    fileText.className = 'file-text';
    const name = document.createElement('p');
    name.className = 'file-name';
    name.textContent = item.fileName;
    name.title = item.fileName;
    const meta = document.createElement('p');
    meta.className = 'file-meta';
    meta.textContent = `${humanSize(item.sizeBytes)} · ${item.extension ? item.extension.toUpperCase() : 'No extension'}`;
    fileText.append(name, meta);
    fileSummary.append(createFileIcon(item.extension), fileText);

    const formatControl = document.createElement('label');
    formatControl.className = 'format-control';
    const formatCaption = document.createElement('span');
    formatCaption.textContent = 'Convert to';
    const select = document.createElement('select');
    select.className = 'row-format';
    select.setAttribute('aria-label', `Output format for ${item.fileName}`);
    if (item.formats.length === 0) {
      select.add(new Option('Unsupported file', ''));
      select.disabled = true;
    } else {
      for (const format of item.formats) {
        select.add(new Option(format.label, format.extension));
      }
      select.value = item.selectedFormat;
    }
    formatControl.append(formatCaption, select);

    const statusCell = document.createElement('div');
    statusCell.className = 'queue-status';
    const statusLine = document.createElement('div');
    statusLine.className = `status-line ${item.status.toLowerCase()}`;
    statusLine.title = item.errorMessage ?? '';
    const statusDot = document.createElement('span');
    statusDot.className = 'status-dot';
    const statusText = document.createElement('span');
    statusText.textContent = statusLabel(item.status);
    statusLine.append(statusDot, statusText);
    const progressTrack = document.createElement('div');
    progressTrack.className = 'progress-track';
    const progressFill = document.createElement('div');
    progressFill.className = 'progress-fill';
    progressFill.style.width = `${item.progress}%`;
    progressTrack.append(progressFill);
    statusCell.append(statusLine, progressTrack);

    const convertButton = document.createElement('button');
    convertButton.className = 'button secondary row-convert';
    convertButton.type = 'button';
    convertButton.textContent = item.status === 'Done' ? 'Again' : 'Convert';
    convertButton.disabled = item.formats.length === 0 || item.status === 'Converting';
    convertButton.addEventListener('click', () => void convertQueueItem(item));

    const removeButton = iconButton('Remove from queue', removeIcon, 'remove-file');
    removeButton.addEventListener('click', () => {
      const index = queue.findIndex((candidate) => candidate.id === item.id);
      if (index >= 0) queue.splice(index, 1);
      renderQueue();
    });

    const showFolderButton = iconButton('Show output in folder', folderIcon, 'show-folder');
    showFolderButton.disabled = item.status !== 'Done' || !item.outputPath;
    showFolderButton.addEventListener('click', () => {
      if (item.outputPath) void window.morphix.showInFolder(item.outputPath);
    });

    select.addEventListener('change', () => {
      item.selectedFormat = select.value;
      updateBulkFormats();
    });

    row.append(fileSummary, formatControl, statusCell, convertButton, removeButton, showFolderButton);
    fileQueue.append(row);
  }
  updateBulkFormats();
}

function updateBulkFormats() {
  const previous = bulkFormat.value;
  const formats = new Map<string, string>();
  for (const item of queue) {
    for (const format of item.formats) formats.set(format.extension, format.label);
  }

  bulkFormat.replaceChildren(new Option('Choose format', ''));
  for (const [extension, label] of formats) {
    bulkFormat.add(new Option(label, extension));
  }
  bulkFormat.disabled = formats.size === 0;
  if (formats.has(previous)) bulkFormat.value = previous;
  else if (formats.size === 1) bulkFormat.value = formats.keys().next().value ?? '';

  const compatibleReady = queue.filter(
    (item) => item.status !== 'Converting' && item.formats.some((format) => format.extension === bulkFormat.value),
  ).length;
  convertAllButton.disabled = compatibleReady === 0 || !bulkFormat.value;
}

function setProgress(item: QueueItem, progress: number) {
  item.progress = Math.max(0, Math.min(100, progress));
  const row = fileQueue.querySelector<HTMLElement>(`[data-id="${CSS.escape(item.id)}"]`);
  const fill = row?.querySelector<HTMLElement>('.progress-fill');
  if (fill) fill.style.width = `${item.progress}%`;
}

async function convertQueueItem(item: QueueItem) {
  if (item.status === 'Converting' || !item.selectedFormat || !item.inputPath) return;
  item.status = 'Converting';
  item.progress = 4;
  item.errorMessage = undefined;
  renderQueue();

  const timer = window.setInterval(() => {
    setProgress(item, Math.min(92, item.progress + 4 + Math.random() * 8));
  }, 130);

  try {
    const result = await window.morphix.convert({
      inputPath: item.inputPath,
      targetFormat: item.selectedFormat,
    });
    item.status = result.status;
    item.outputPath = result.outputPath;
    item.errorMessage = result.errorMessage;
    item.progress = result.status === 'Done' ? 100 : 0;
  } catch (error) {
    item.status = 'Failed';
    item.progress = 0;
    item.errorMessage = error instanceof Error ? error.message : 'Conversion failed.';
  } finally {
    window.clearInterval(timer);
    renderQueue();
  }
}

function addFiles(files: FileList | File[]) {
  for (const file of Array.from(files)) {
    const extension = getExtension(file.name);
    const category = findCategory(extension);
    const formats = formatsFor(extension, category);
    const inputPath = window.morphix.getPathForFile(file);
    queue.push({
      id: crypto.randomUUID(),
      fileName: file.name,
      inputPath,
      sizeBytes: file.size,
      extension,
      category,
      formats,
      selectedFormat: formats[0]?.extension ?? '',
      status: !category || !inputPath ? 'Failed' : 'Ready',
      progress: 0,
      outputPath: null,
      errorMessage: !category ? 'Unsupported file type.' : !inputPath ? 'Could not read the local file path.' : undefined,
    });
  }
  renderQueue();
}

function renderHistory() {
  const formats = new Set<string>();
  for (const entry of history) {
    formats.add(entry.fromFormat);
    formats.add(entry.toFormat);
  }
  const selectedFormatFilter = historyFormat.value;
  historyFormat.replaceChildren(new Option('All formats', 'all'));
  for (const format of [...formats].sort()) historyFormat.add(new Option(format, format));
  if (formats.has(selectedFormatFilter)) historyFormat.value = selectedFormatFilter;
  else historyFormat.value = 'all';

  const currentSearch = historySearch.value.trim().toLowerCase();
  const currentStatus = historyStatus.value;
  const currentFormat = historyFormat.value;
  const filtered = history.filter((entry) => {
    const searchable = `${entry.fileName} ${entry.fromFormat} ${entry.toFormat}`.toLowerCase();
    const statusMatches = currentStatus === 'all' || entry.status === currentStatus;
    const formatMatches = currentFormat === 'all' || entry.fromFormat === currentFormat || entry.toFormat === currentFormat;
    return searchable.includes(currentSearch) && statusMatches && formatMatches;
  });

  historyList.replaceChildren();
  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    const title = document.createElement('strong');
    title.textContent = history.length === 0 ? 'No conversions yet' : 'No matching conversions';
    const description = document.createElement('span');
    description.textContent = history.length === 0
      ? 'Completed and failed conversions will appear here.'
      : 'Try another search or filter.';
    empty.append(title, description);
    historyList.append(empty);
    return;
  }

  for (const entry of filtered) {
    historyList.append(createHistoryRow(entry));
  }
}

function createHistoryRow(entry: HistoryEntry) {
  const row = document.createElement('article');
  row.className = 'history-row';

  const file = document.createElement('div');
  file.className = 'history-file';
  file.append(createFileIcon(entry.fromFormat));
  const fileText = document.createElement('div');
  fileText.className = 'file-text';
  const fileName = document.createElement('p');
  fileName.className = 'file-name';
  fileName.textContent = entry.fileName;
  fileName.title = entry.fileName;
  const filePath = document.createElement('p');
  filePath.className = 'file-meta';
  filePath.textContent = entry.status === 'Done' ? entry.outputPath ?? 'Output created' : entry.errorMessage ?? 'Conversion failed';
  filePath.title = filePath.textContent;
  fileText.append(fileName, filePath);
  file.append(fileText);

  const formats = document.createElement('div');
  formats.className = 'history-formats';
  formats.append(document.createTextNode(entry.fromFormat));
  const arrow = document.createElement('span');
  arrow.textContent = '→';
  formats.append(arrow, document.createTextNode(entry.toFormat));

  const meta = document.createElement('div');
  meta.className = 'history-meta';
  const date = document.createElement('div');
  date.className = 'history-date';
  date.textContent = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(entry.date));
  const size = document.createElement('div');
  size.className = 'history-size';
  size.textContent = entry.status === 'Done' ? humanSize(entry.outputSizeBytes) : '—';
  meta.append(date, size);

  const status = document.createElement('div');
  status.className = `history-status ${entry.status.toLowerCase()}`;
  const statusDot = document.createElement('span');
  statusDot.className = 'status-dot';
  status.append(statusDot, document.createTextNode(entry.status));

  const actions = document.createElement('div');
  actions.className = 'history-actions';
  const inputFormat = entry.outputPath ? getExtension(entry.outputPath) : getExtension(entry.inputPath);
  const category = findCategory(inputFormat);
  const repeatFormats = formatsFor(inputFormat, category);
  const repeatSelect = document.createElement('select');
  repeatSelect.setAttribute('aria-label', `New format for ${entry.fileName}`);
  if (repeatFormats.length === 0) {
    repeatSelect.add(new Option('No formats', ''));
    repeatSelect.disabled = true;
  } else {
    for (const format of repeatFormats) repeatSelect.add(new Option(format.label, format.extension));
  }

  const repeatButton = document.createElement('button');
  repeatButton.className = 'button secondary';
  repeatButton.type = 'button';
  repeatButton.textContent = 'Again';
  repeatButton.disabled = repeatFormats.length === 0;
  repeatButton.addEventListener('click', () => {
    const sourcePath = entry.outputPath ?? entry.inputPath;
    void window.morphix
      .convert({ inputPath: sourcePath, targetFormat: repeatSelect.value })
      .then(refreshHistory)
      .catch((error: unknown) => showSettingsFeedback(error instanceof Error ? error.message : 'Could not convert again.'));
  });

  const openButton = iconButton('Open output file', openIcon);
  openButton.disabled = entry.status !== 'Done' || !entry.outputPath;
  openButton.addEventListener('click', () => {
    if (entry.outputPath) void window.morphix.openFile(entry.outputPath);
  });
  const showButton = iconButton('Show output in folder', folderIcon);
  showButton.disabled = entry.status !== 'Done' || !entry.outputPath;
  showButton.addEventListener('click', () => {
    if (entry.outputPath) void window.morphix.showInFolder(entry.outputPath);
  });
  const deleteButton = iconButton('Delete history entry', removeIcon);
  deleteButton.addEventListener('click', () => {
    void window.morphix.deleteHistoryEntry(entry.id).then(refreshHistory);
  });

  actions.append(repeatSelect, repeatButton, openButton, showButton, deleteButton);
  row.append(file, formats, meta, status, actions);
  return row;
}

async function refreshHistory() {
  history = await window.morphix.getHistory();
  renderHistory();
}

function showSettingsFeedback(message: string) {
  window.clearTimeout(feedbackTimer);
  settingsFeedback.textContent = message;
  feedbackTimer = window.setTimeout(() => { settingsFeedback.textContent = ''; }, 2200);
}

function currentDateStamp() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function updateFilenamePreview() {
  const template = filenameTemplate.value.trim() || '{name}_{date}';
  const fileName = template
    .replaceAll('{name}', 'Example report')
    .replaceAll('{date}', currentDateStamp());
  filenamePreview.textContent = `${fileName}.pdf`;
}

async function refreshSettings() {
  const settings = await window.morphix.getSettings();
  outputFolderText.textContent = settings.outputFolder;
  outputFolderText.title = settings.outputFolder;
  filenameTemplate.value = settings.filenameTemplate;
  launchOnStartup.checked = settings.launchOnStartup;
  updateFilenamePreview();
}

function switchTab(tabName: 'convert' | 'history' | 'settings') {
  for (const item of navItems) {
    const isCurrent = item.dataset.tab === tabName;
    item.classList.toggle('active', isCurrent);
    if (isCurrent) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }

  convertView.hidden = tabName !== 'convert';
  historyView.hidden = tabName !== 'history';
  settingsView.hidden = tabName !== 'settings';
  bulkControls.hidden = tabName !== 'convert';
  pageTitle.textContent = tabName[0].toUpperCase() + tabName.slice(1);
  pageEyebrow.textContent = tabName === 'settings' ? 'PREFERENCES' : 'WORKSPACE';
  if (tabName === 'history') void refreshHistory();
  if (tabName === 'settings') void refreshSettings();
}

navItems.forEach((item) => {
  item.addEventListener('click', () => {
    const tabName = item.dataset.tab as 'convert' | 'history' | 'settings' | undefined;
    if (tabName) switchTab(tabName);
  });
});

browseFilesButton.addEventListener('click', (event) => {
  event.stopPropagation();
  filePicker.click();
});
dropZone.addEventListener('click', () => filePicker.click());
dropZone.addEventListener('keydown', (event) => {
  if (event.target === dropZone && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    filePicker.click();
  }
});
filePicker.addEventListener('change', () => {
  if (filePicker.files?.length) addFiles(filePicker.files);
  filePicker.value = '';
});

for (const eventName of ['dragenter', 'dragover'] as const) {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.add('drag-over');
  });
}
dropZone.addEventListener('dragleave', (event) => {
  event.preventDefault();
  dropZone.classList.remove('drag-over');
});

// Prevent Chromium's default file navigation at the window level, then handle
// the drop in capture phase so nested SVGs/buttons cannot swallow the files.
window.addEventListener('dragover', (event) => {
  if (event.dataTransfer?.types.includes('Files')) {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }
});
document.addEventListener('drop', (event) => {
  const files = event.dataTransfer?.files;
  if (!files?.length) return;
  event.preventDefault();
  dropZone.classList.remove('drag-over');
  if (dropZone.contains(event.target as Node)) addFiles(files);
}, true);

bulkFormat.addEventListener('change', () => {
  const selected = bulkFormat.value;
  for (const item of queue) {
    const compatible = item.formats.find((format) => format.extension === selected);
    if (compatible) item.selectedFormat = compatible.extension;
  }
  renderQueue();
});

convertAllButton.addEventListener('click', () => {
  const selected = bulkFormat.value;
  const compatible = queue.filter((item) =>
    item.status !== 'Converting' && item.formats.some((format) => format.extension === selected),
  );
  for (const item of compatible) item.selectedFormat = selected;
  void Promise.all(compatible.map((item) => convertQueueItem(item)));
});

clearQueueButton.addEventListener('click', () => {
  queue.splice(0, queue.length);
  renderQueue();
});

historySearch.addEventListener('input', renderHistory);
historyStatus.addEventListener('change', renderHistory);
historyFormat.addEventListener('change', renderHistory);
clearHistoryButton.addEventListener('click', () => {
  if (!history.length) return;
  const confirmed = window.confirm('Clear conversion history? Output files will stay in their folders.');
  if (confirmed) void window.morphix.clearHistory().then(refreshHistory);
});

chooseFolderButton.addEventListener('click', async () => {
  const settings = await window.morphix.chooseOutputFolder();
  if (settings) {
    outputFolderText.textContent = settings.outputFolder;
    outputFolderText.title = settings.outputFolder;
    showSettingsFeedback('Output folder updated.');
  }
});

filenameTemplate.addEventListener('input', updateFilenamePreview);
filenameTemplate.addEventListener('change', async () => {
  const settings = await window.morphix.updateSettings({ filenameTemplate: filenameTemplate.value });
  filenameTemplate.value = settings.filenameTemplate;
  updateFilenamePreview();
  showSettingsFeedback('Filename template saved.');
});

launchOnStartup.addEventListener('change', async () => {
  await window.morphix.updateSettings({ launchOnStartup: launchOnStartup.checked });
  showSettingsFeedback(launchOnStartup.checked ? 'Morphix will open when you sign in.' : 'Startup launch is off.');
});

window.morphix.onHistoryChanged(() => {
  history = [];
  if (!historyView.hidden) void refreshHistory();
});

renderQueue();
updateFilenamePreview();
void refreshSettings();
void refreshHistory();
