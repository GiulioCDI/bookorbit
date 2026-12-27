import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { isUnrarError, withRarFile } from './rar-file';
import { buildTestRar } from './rar-test-archive';

describe('withRarFile', () => {
  let dir: string;
  let archive: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'bookorbit-rar-test-'));
    archive = join(dir, 'book.cbr');
    await writeFile(
      archive,
      buildTestRar([
        { name: 'one.jpg', data: Buffer.from('first') },
        { name: 'two.jpg', data: Buffer.from('second') },
      ]),
    );
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  function extractInto(folder: string, entry: string): Promise<unknown> {
    return withRarFile({ filepath: archive, targetPath: join(dir, folder), filenameTransform: () => folder }, (extractor) => [
      ...extractor.extract({ files: [entry] }).files,
    ]);
  }

  it('keeps extractions that start together in their own folders', async () => {
    await Promise.all([mkdir(join(dir, 'a')), mkdir(join(dir, 'b'))]);
    // The library loads on first use, which would space the two extractions apart.
    await withRarFile({ filepath: archive }, () => undefined);

    await Promise.all([extractInto('a', 'one.jpg'), extractInto('b', 'two.jpg')]);

    await expect(readdir(join(dir, 'a'))).resolves.toEqual(['a']);
    await expect(readFile(join(dir, 'a', 'a'), 'utf8')).resolves.toBe('first');
    await expect(readFile(join(dir, 'b', 'b'), 'utf8')).resolves.toBe('second');
  });

  it('still opens archives after one that failed', async () => {
    const notRar = join(dir, 'broken.cbr');
    await writeFile(notRar, 'not a rar archive');

    const [broken, working] = await Promise.allSettled([
      withRarFile({ filepath: notRar }, (extractor) => [...extractor.getFileList().fileHeaders]),
      withRarFile({ filepath: archive }, (extractor) => [...extractor.getFileList().fileHeaders].map((header) => header.name)),
    ]);

    expect(broken.status === 'rejected' && isUnrarError(broken.reason)).toBe(true);
    expect(working).toEqual({ status: 'fulfilled', value: ['one.jpg', 'two.jpg'] });
  });
});
