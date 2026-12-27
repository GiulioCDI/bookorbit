import { mkdtemp, readFile, rm } from 'fs/promises';
import type { FileHeader } from 'node-unrar-js';
import { tmpdir } from 'os';
import { join } from 'path';
import { isUnrarError, withRarFile } from '../../../common/archive/rar-file';

const EXTRACTED_NAME = 'entry';

/**
 * Reads one entry of a CBR without loading the archive. The library can only extract from a file to
 * a file, so the entry goes through a private temporary folder. Null when nothing matches.
 */
export async function readCbrEntry(absolutePath: string, files: string[] | ((header: FileHeader) => boolean)): Promise<Buffer | null> {
  const tempDir = await mkdtemp(join(tmpdir(), 'bookorbit-cbr-'));
  try {
    const found = await withRarFile({ filepath: absolutePath, targetPath: tempDir, filenameTransform: () => EXTRACTED_NAME }, (extractor) => {
      let extracted = false;
      try {
        for (const file of extractor.extract({ files }).files) {
          if (!file.fileHeader.flags.directory) extracted = true;
        }
      } catch (err) {
        // Some RAR 1.5 archives throw ERAR_BAD_DATA at the end-of-archive marker.
        // If the entry was already extracted, use it.
        if (!extracted || !isUnrarError(err)) throw err;
      }
      return extracted;
    });
    return found ? await readFile(join(tempDir, EXTRACTED_NAME)) : null;
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}
