import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { createSevenZipTempId, getSevenZip } from '../sevenzip';

/** Writes a 7z archive holding `files` for tests, with the real library. */
export async function writeTestSevenZip(archivePath: string, files: Record<string, string | Buffer>, args: string[] = []): Promise<void> {
  const sourceDir = await mkdtemp(join(tmpdir(), 'bookorbit-7z-source-'));
  const sevenZip = await getSevenZip();
  const { FS } = sevenZip;
  const mounts = { source: `/${createSevenZipTempId('source')}`, target: `/${createSevenZipTempId('target')}` };
  try {
    for (const [name, content] of Object.entries(files)) {
      await mkdir(dirname(join(sourceDir, name)), { recursive: true });
      await writeFile(join(sourceDir, name), content);
    }
    FS.mkdir(mounts.source);
    FS.mkdir(mounts.target);
    FS.mount(FS.filesystems.NODEFS, { root: sourceDir }, mounts.source);
    FS.mount(FS.filesystems.NODEFS, { root: dirname(archivePath) }, mounts.target);
    sevenZip.callMain(['a', '-t7z', '-r', ...args, `${mounts.target}/${archivePath.slice(dirname(archivePath).length + 1)}`, `${mounts.source}/*`]);
  } finally {
    for (const mount of Object.values(mounts)) {
      FS.unmount(mount);
      FS.rmdir(mount);
    }
    await rm(sourceDir, { recursive: true, force: true });
  }
}
