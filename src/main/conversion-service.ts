import { constants } from 'node:fs';
import { copyFile, mkdir, stat } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import type { AppSettings } from '../shared/contracts';

export interface ConversionResult {
  outputPath: string;
  sizeBytes: number;
}

export interface ConversionService {
  convert(inputPath: string, targetFormat: string, options: AppSettings): Promise<ConversionResult>;
}

function localDateStamp(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function safeStem(inputPath: string, template: string) {
  const originalName = basename(inputPath, extname(inputPath));
  const expanded = (template.trim() || '{name}_{date}')
    .replaceAll('{name}', originalName)
    .replaceAll('{date}', localDateStamp(new Date()));
  const sanitized = expanded
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/g, '')
    .trim();
  return sanitized || originalName || 'converted-file';
}

function wait(milliseconds: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
}

export class MockConversionService implements ConversionService {
  async convert(inputPath: string, targetFormat: string, options: AppSettings): Promise<ConversionResult> {
    await wait(1000 + Math.floor(Math.random() * 1001));

    const extension = targetFormat.toLowerCase().replace(/^\./, '');
    if (!extension) throw new Error('Choose a target format first.');

    await mkdir(options.outputFolder, { recursive: true });
    const stem = safeStem(inputPath, options.filenameTemplate);
    let suffix = 0;
    let outputPath = '';

    while (true) {
      const candidateStem = suffix === 0 ? stem : `${stem} (${suffix + 1})`;
      outputPath = join(options.outputFolder, `${candidateStem}.${extension}`);
      try {
        await copyFile(inputPath, outputPath, constants.COPYFILE_EXCL);
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        suffix += 1;
      }
    }

    const outputStats = await stat(outputPath);
    return { outputPath, sizeBytes: outputStats.size };
  }
}
