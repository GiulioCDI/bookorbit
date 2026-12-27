import { posix } from 'path';
import { readSevenZipEntry } from '../../../common/archive/sevenzip-entry';
import { MAX_CBZ_ENTRY_BYTES } from '../../../common/cbz-zip-reader';
import { compareArchiveEntryNames, isArchiveImageFile, isHiddenArchivePath } from './archive-image-utils';

/** The first image by file name, the order the comic reader shows CB7 pages in. */
export async function extractCb7Cover(absolutePath: string): Promise<Buffer | null> {
  try {
    return await readSevenZipEntry(
      absolutePath,
      (entries) =>
        entries
          .filter(
            ({ path, sizeBytes }) => isArchiveImageFile(path) && !isHiddenArchivePath(path) && sizeBytes > 0 && sizeBytes <= MAX_CBZ_ENTRY_BYTES,
          )
          .sort((a, b) => compareArchiveEntryNames(posix.basename(a.path), posix.basename(b.path)) || compareArchiveEntryNames(a.path, b.path))[0],
    );
  } catch {
    return null;
  }
}
