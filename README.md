# Morphix

Morphix is a Windows Electron app with a small always-on-top floating orb and a full conversion workspace. Drop a supported file onto the orb to open its radial format picker, or double-click the orb to open the main window. Conversions currently use a mock service: it waits briefly, copies the input file to the output folder with the selected extension, and records the result. It does not change the file contents.

## Requirements

- Windows 10 or 11
- Node.js 20.19+ or 22.12+
- npm

## Run in development

```powershell
npm install
npm run dev
```

`npm run dev` starts the Vite renderer, compiles the Electron TypeScript files in watch mode, and opens the orb near the bottom-right of the primary display. Drag the orb to reposition it, drop a supported file to open the radial menu, or double-click its center to open Morphix.

In development, a detached DevTools window opens for the orb. Its Console shows `[Morphix debug]` messages for pointer input, dragging, double-clicks, and file drops.

The tray menu has **Open Morphix** and **Quit**. Closing the main window hides it while the orb and tray keep running. Right-click the orb for the same app actions.

## Build and launch

```powershell
npm run build
npm start
```

The build output is written to `dist/` and `dist-electron/`. Packaging as a Windows installer can be added later with a tool such as electron-builder or Electron Forge.

## Main window

- **Convert:** Drop or browse for multiple files, choose a valid output format per file, and convert individual rows or all compatible files to one format. Each row shows status and progress. Completed outputs can be opened or shown in File Explorer.
- **History:** Search and filter conversions by status or format, open or locate outputs, convert a completed output again, or remove history entries. Clearing history asks for confirmation and does not delete output files.
- **Settings:** Choose an output folder, preview and save a filename template (`{name}_{date}` by default), and toggle launch on Windows startup. The default output folder is `Documents/Morphix`.

Settings and conversion history are stored as JSON in Electron's `app.getPath('userData')` directory and persist between launches.

## Project structure

```text
src/
  main/
    index.ts                 Electron windows, tray, and IPC handlers
    app-storage.ts           JSON settings and conversion history persistence
    conversion-service.ts    ConversionService interface and mock copier
    tray-icon.png            Morphix tray icon
  preload/
    index.ts                 Typed, context-isolated renderer API
  renderer/
    index.html               Floating orb and radial format ring
    main.ts                  Orb drag/drop, ring, and conversion requests
    main-window.html         Convert, History, and Settings workspace
    main-window.ts           Queue, history, filters, and settings behavior
    style.css                Orb and radial menu tokens and styling
    main-window.css          Workspace tokens and styling
    format-map.json          Input categories and supported output formats
  shared/
    contracts.ts             Shared IPC and history/settings types
```

## Supported input groups

The extension and output format map lives in [`src/renderer/format-map.json`](src/renderer/format-map.json). Add an extension to a category's `extensions` list to recognize it, and add an `{ "extension", "label" }` entry to `formats` to offer it as an output. A file's own format is filtered out automatically. JPEG is treated as JPG and TIF as TIFF when filtering.

| Category | Recognized extensions | Output choices |
| --- | --- | --- |
| Document | PDF, DOC, DOCX, TXT, RTF, ODT | PDF, DOCX, TXT, RTF, ODT |
| Image | PNG, JPG, JPEG, WEBP, GIF, BMP, TIF, TIFF | PNG, JPG, WEBP, GIF, BMP, TIFF |
| Audio | MP3, WAV, FLAC, AAC, OGG, M4A | MP3, WAV, FLAC, AAC, OGG, M4A |
| Video | MP4, MOV, AVI, MKV, WEBM | MP4, MOV, AVI, MKV, WEBM |
| Spreadsheet | XLSX, XLS, CSV, ODS, TSV | XLSX, XLS, CSV, ODS, TSV |

The orb and workspace use the same `ConversionService` in the main process and write to the same history store. Renderer windows use a typed preload API with context isolation enabled and Node integration disabled.
