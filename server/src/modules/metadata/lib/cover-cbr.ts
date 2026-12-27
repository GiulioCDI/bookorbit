import { isUnrarError, withRarFile } from '../../../common/archive/rar-file';
import { compareArchiveEntryNames, isArchiveImageFile, isHiddenArchivePath } from './archive-image-utils';
import { readCbrEntry } from './cbr-entry';

export async function extractCbrCover(absolutePath: string): Promise<Buffer | null> {
  try {
    // First pass: list files to find the first image, sorted naturally.
    const images = await withRarFile({ filepath: absolutePath }, (extractor) => {
      const names: string[] = [];
      try {
        for (const h of extractor.getFileList().fileHeaders) {
          if (!h.flags.directory && isArchiveImageFile(h.name) && !isHiddenArchivePath(h.name)) names.push(h.name);
        }
      } catch (err) {
        // Some RAR 1.5 archives throw ERAR_BAD_DATA at the end-of-archive marker
        // instead of ERAR_END_ARCHIVE. Accept partial results if we have images.
        if (!isUnrarError(err) || names.length === 0) throw err;
      }
      return names;
    });
    if (images.length === 0) return null;
    images.sort(compareArchiveEntryNames);

    // Second pass: pass an array so the extractor stops after the first match
    // and never hits the malformed end-of-archive marker in some RAR 1.5 files.
    return await readCbrEntry(absolutePath, [images[0]]);
  } catch {
    return null;
  }
}
