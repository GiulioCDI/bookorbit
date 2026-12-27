import { basename, dirname } from 'path';
import { captureSevenZipOutput, createSevenZipTempId, getSevenZip, type SevenZipModule } from '../sevenzip';

export interface SevenZipEntry {
  path: string;
  sizeBytes: number;
}

const ENTRIES_START = '----------';

/** Regular files in the output of `7z l -slt`: one `Key = value` block per entry, after a dashed line. */
export function parseSevenZipListing(lines: string[]): SevenZipEntry[] {
  const entries: SevenZipEntry[] = [];
  let path: string | null = null;
  let sizeBytes = 0;

  for (const line of lines.slice(lines.indexOf(ENTRIES_START) + 1)) {
    if (line.startsWith('Path = ')) {
      path = line.slice('Path = '.length);
      sizeBytes = 0;
    } else if (line.startsWith('Size = ')) {
      sizeBytes = Number(line.slice('Size = '.length)) || 0;
    } else if (line.startsWith('Attributes = ') && path !== null) {
      // "A -rw-r--r--", "D drwxr-xr-x", "A lrwxrwxrwx"; an archive made on Windows has no second part.
      const [flags = '', unixMode = ''] = line.slice('Attributes = '.length).split(' ');
      if (!flags.includes('D') && !/^[dl]/.test(unixMode)) entries.push({ path, sizeBytes });
      path = null;
    }
  }

  return entries;
}

/**
 * Reads one entry of a 7z archive without loading the archive: 7-Zip reads it from disk through a
 * mounted folder and only the picked entry is unpacked, in memory. `pick` sees the sizes first, so
 * it is what bounds that. Null when it picks nothing.
 */
export async function readSevenZipEntry(absolutePath: string, pick: (entries: SevenZipEntry[]) => SevenZipEntry | undefined): Promise<Buffer | null> {
  const sevenZip = await getSevenZip();
  const { FS } = sevenZip;
  const inputDir = `/${createSevenZipTempId('entry_in')}`;
  const outputDir = `/${createSevenZipTempId('entry_out')}`;
  let mounted = false;

  // Synchronous from here on, so nothing else can use the shared instance in between.
  try {
    FS.mkdir(inputDir);
    FS.mkdir(outputDir);
    FS.mount(FS.filesystems.NODEFS, { root: dirname(absolutePath) }, inputDir);
    mounted = true;

    const archivePath = `${inputDir}/${basename(absolutePath)}`;
    // An empty password (-p) makes an encrypted archive fail instead of waiting for one to be typed.
    const listing = captureSevenZipOutput(() => sevenZip.callMain(['l', '-slt', '-p', '-spd', archivePath]));
    const entry = pick(parseSevenZipListing(listing));
    if (!entry) return null;

    // -spd keeps `*` and `?` in the entry's name from selecting other entries.
    sevenZip.callMain(['e', '-y', '-p', '-spd', `-o${outputDir}`, `-i!${entry.path}`, archivePath]);

    const name = FS.readdir(outputDir).find((file) => file !== '.' && file !== '..');
    if (!name || !FS.isFile(FS.lstat(`${outputDir}/${name}`).mode)) return null;
    const bytes = FS.readFile(`${outputDir}/${name}`);
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  } finally {
    // Unmount first: the cleanup must never reach the real folder behind the mount.
    if (mounted) FS.unmount(inputDir);
    removeWorkDirs(sevenZip, inputDir, outputDir);
  }
}

function removeWorkDirs({ FS }: SevenZipModule, inputDir: string, outputDir: string): void {
  try {
    for (const name of FS.readdir(outputDir)) {
      if (name !== '.' && name !== '..') FS.unlink(`${outputDir}/${name}`);
    }
    FS.rmdir(outputDir);
    FS.rmdir(inputDir);
  } catch {
    // Best effort: a leftover entry only costs memory, never the import.
  }
}
