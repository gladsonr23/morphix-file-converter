import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  screen,
  shell,
  Tray,
} from 'electron';
import { randomUUID } from 'node:crypto';
import { extname, join, resolve, basename } from 'node:path';
import formatMap from '../renderer/format-map.json';
import { JsonAppStorage } from './app-storage';
import { MockConversionService, type ConversionService } from './conversion-service';
import type { AppSettings, ConversionRequest, HistoryEntry } from '../shared/contracts';

const INITIAL_WINDOW_SIZE = 72;
const MIN_WIDGET_SIZE = 64;
const MAX_WIDGET_SIZE = 1200;

type FormatDefinition = { extension: string; label: string };
type CategoryDefinition = { extensions: string[]; formats: FormatDefinition[] };
const categories = formatMap.categories as Record<string, CategoryDefinition>;

let widget: BrowserWindow | null = null;
let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let storage: JsonAppStorage;
const conversionService: ConversionService = new MockConversionService();
let quitting = false;

function clampBounds(x: number, y: number, width: number, height: number) {
  const display = screen.getDisplayMatching({ x, y, width, height });
  const area = display.workArea;
  return {
    x: Math.max(area.x, Math.min(x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(y, area.y + area.height - height)),
    width,
    height,
  };
}

function canonicalExtension(extension: string) {
  const normalized = extension.toLowerCase().replace(/^\./, '');
  if (normalized === 'jpeg') return 'jpg';
  if (normalized === 'tif') return 'tiff';
  return normalized;
}

function categoryForInput(inputPath: string) {
  const extension = extname(inputPath).slice(1).toLowerCase();
  const canonical = canonicalExtension(extension);
  const match = Object.entries(categories).find(([, category]) =>
    category.extensions.some((candidate) => canonicalExtension(candidate) === canonical),
  );
  return match ? { name: match[0], extension, category: match[1] } : null;
}

function findOutputFormat(category: CategoryDefinition, targetFormat: string) {
  const normalizedTarget = canonicalExtension(targetFormat);
  return category.formats.find(
    (format) => canonicalExtension(format.extension) === normalizedTarget,
  );
}

function notifyHistoryChanged() {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send('history:changed');
  }
}

function openMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    return;
  }

  const window = new BrowserWindow({
    width: 1040,
    height: 720,
    minWidth: 840,
    minHeight: 600,
    title: 'Morphix',
    backgroundColor: '#141416',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow = window;
  if (process.argv.includes('--dev')) {
    void window.loadURL('http://127.0.0.1:5173/main-window.html');
  } else {
    void window.loadFile(resolve(__dirname, '../../dist/renderer/main-window.html'));
  }

  window.once('ready-to-show', () => {
    if (window.isDestroyed()) return;
    window.show();
    window.focus();
  });
  window.on('close', (event) => {
    if (!quitting) {
      event.preventDefault();
      window.hide();
    }
  });
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null;
  });
}

function createWidget() {
  const area = screen.getPrimaryDisplay().workArea;
  const startX = area.x + area.width - INITIAL_WINDOW_SIZE - 32;
  const startY = area.y + area.height - INITIAL_WINDOW_SIZE - 96;

  widget = new BrowserWindow({
    x: startX,
    y: startY,
    width: INITIAL_WINDOW_SIZE,
    height: INITIAL_WINDOW_SIZE,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    focusable: true,
    hasShadow: false,
    skipTaskbar: true,
    autoHideMenuBar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  widget.setIgnoreMouseEvents(false);
  widget.setAlwaysOnTop(true, 'floating');
  widget.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  if (process.argv.includes('--dev')) {
    void widget.loadURL('http://127.0.0.1:5173');
    widget.webContents.openDevTools({ mode: 'detach' });
  } else {
    void widget.loadFile(resolve(__dirname, '../../dist/renderer/index.html'));
  }

  widget.once('ready-to-show', () => widget?.show());
  widget.webContents.on('context-menu', (event) => {
    event.preventDefault();
    const contextMenu = Menu.buildFromTemplate([
      { label: 'Open Morphix', click: openMainWindow },
      { type: 'separator' },
      { label: 'Quit Morphix', click: () => app.quit() },
    ]);
    contextMenu.popup({ window: widget ?? undefined });
  });
  widget.on('closed', () => {
    widget = null;
  });
}

function createTray() {
  const iconPath = join(app.getAppPath(), 'src/main/tray-icon.png');
  const icon = nativeImage.createFromPath(iconPath);
  tray = new Tray(icon);
  tray.setToolTip('Morphix');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Morphix', click: openMainWindow },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]),
  );
  tray.on('click', openMainWindow);
}

function applyLaunchAtStartup(enabled: boolean) {
  if (process.platform !== 'win32') return;
  app.setLoginItemSettings({
    openAtLogin: enabled,
    path: process.execPath,
    args: [app.getAppPath()],
  });
}

ipcMain.handle('widget:set-expanded', (_event, _expanded: boolean, requestedSize: number) => {
  if (!widget || widget.isDestroyed()) return;

  const bounds = widget.getBounds();
  const requested = Number.isFinite(requestedSize) ? requestedSize : INITIAL_WINDOW_SIZE;
  const size = Math.max(MIN_WIDGET_SIZE, Math.min(Math.round(requested), MAX_WIDGET_SIZE));
  const centeredX = Math.round(bounds.x + (bounds.width - size) / 2);
  const centeredY = Math.round(bounds.y + (bounds.height - size) / 2);
  widget.setBounds(clampBounds(centeredX, centeredY, size, size));
});

ipcMain.on('widget:move-by', (event, deltaX: number, deltaY: number) => {
  if (!widget || widget.isDestroyed() || event.sender !== widget.webContents) return;
  if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return;

  const bounds = widget.getBounds();
  const next = clampBounds(
    Math.round(bounds.x + deltaX),
    Math.round(bounds.y + deltaY),
    bounds.width,
    bounds.height,
  );
  widget.setPosition(next.x, next.y);
});

ipcMain.handle('widget:open-main', () => openMainWindow());

ipcMain.handle('conversion:run', async (_event, request: ConversionRequest): Promise<HistoryEntry> => {
  const inputPath = typeof request?.inputPath === 'string' ? request.inputPath : '';
  const targetFormat = typeof request?.targetFormat === 'string' ? request.targetFormat : '';
  const input = categoryForInput(inputPath);
  const target = input ? findOutputFormat(input.category, targetFormat) : undefined;
  if (!input || !target || canonicalExtension(input.extension) === canonicalExtension(target.extension)) {
    throw new Error('That output format is not supported for this file.');
  }

  const entry: HistoryEntry = {
    id: randomUUID(),
    fileName: basename(inputPath),
    inputPath,
    fromFormat: input.extension.toUpperCase(),
    toFormat: target.label,
    date: new Date().toISOString(),
    outputPath: null,
    outputSizeBytes: 0,
    status: 'Failed',
  };

  try {
    const result = await conversionService.convert(inputPath, target.extension, storage.getSettings());
    entry.outputPath = result.outputPath;
    entry.outputSizeBytes = result.sizeBytes;
    entry.status = 'Done';
  } catch (error) {
    entry.errorMessage = error instanceof Error ? error.message : 'Conversion failed.';
  }

  storage.addHistory(entry);
  notifyHistoryChanged();
  return entry;
});

ipcMain.handle('history:get', () => storage.getHistory());
ipcMain.handle('history:delete', (_event, id: string) => {
  storage.deleteHistoryEntry(id);
  notifyHistoryChanged();
});
ipcMain.handle('history:clear', () => {
  storage.clearHistory();
  notifyHistoryChanged();
});

ipcMain.handle('settings:get', () => storage.getSettings());
ipcMain.handle('settings:update', (_event, patch: Partial<AppSettings>) => {
  const settings = storage.updateSettings(patch ?? {});
  applyLaunchAtStartup(settings.launchOnStartup);
  return settings;
});
ipcMain.handle('settings:choose-output-folder', async () => {
  const currentSettings = storage.getSettings();
  const result = await dialog.showOpenDialog({
    title: 'Choose Morphix output folder',
    defaultPath: currentSettings.outputFolder,
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  const settings = storage.updateSettings({ outputFolder: result.filePaths[0] });
  return settings;
});

ipcMain.handle('file:open', async (_event, filePath: string) => {
  if (typeof filePath !== 'string' || !filePath) return;
  const errorMessage = await shell.openPath(filePath);
  if (errorMessage) throw new Error(errorMessage);
});
ipcMain.handle('file:show-in-folder', (_event, filePath: string) => {
  if (typeof filePath === 'string' && filePath) shell.showItemInFolder(filePath);
});

app.whenReady().then(() => {
  app.setName('Morphix');
  storage = new JsonAppStorage(join(app.getPath('userData'), 'morphix-data.json'), {
    outputFolder: join(app.getPath('documents'), 'Morphix'),
    filenameTemplate: '{name}_{date}',
    launchOnStartup: false,
  });
  applyLaunchAtStartup(storage.getSettings().launchOnStartup);
  createTray();
  createWidget();
});

app.on('before-quit', () => {
  quitting = true;
});

app.on('window-all-closed', () => {
  // Keep the orb and tray alive when the main window is closed.
});

app.on('activate', () => {
  openMainWindow();
});
