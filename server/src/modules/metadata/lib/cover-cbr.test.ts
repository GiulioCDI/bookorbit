vi.mock('fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs/promises')>();
  return { ...actual, readFile: vi.fn(actual.readFile) };
});

import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { buildTestRar, type RarTestEntry } from '../../../common/archive/rar-test-archive';
import { ComicFormatExtractor } from '../extractors/comic-format.extractor';
import { extractCbrMetadata } from './cbz-metadata';
import { extractCbrCover } from './cover-cbr';

const COMIC_INFO = Buffer.from('<ComicInfo><Title>Issue One</Title><Series>Invincible</Series></ComicInfo>');

describe('CBR extraction', () => {
  let dir: string;
  let scratch: string;
  let archive: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'bookorbit-cbr-test-'));
    scratch = join(dir, 'tmp');
    archive = join(dir, 'book.cbr');
    await mkdir(scratch);
    vi.mocked(readFile).mockClear();
    for (const name of ['TMPDIR', 'TEMP', 'TMP']) vi.stubEnv(name, scratch);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  });

  async function writeArchive(entries: RarTestEntry[]): Promise<void> {
    await writeFile(archive, buildTestRar(entries));
  }

  it('reads the naturally-sorted first visible image as the cover', async () => {
    await writeArchive([
      { name: '10.jpg', data: Buffer.from('ten') },
      { name: '2.jpg', data: Buffer.from('two') },
      { name: '.hidden.jpg', data: Buffer.from('hidden') },
    ]);

    await expect(extractCbrCover(archive)).resolves.toEqual(Buffer.from('two'));
  });

  it('chooses a complete base filename before a filename that extends its stem', async () => {
    await writeArchive([
      { name: 'IMG_0004_Seite_001_1L.jpg', data: Buffer.from('page') },
      { name: 'IMG.jpg', data: Buffer.from('cover') },
    ]);

    await expect(extractCbrCover(archive)).resolves.toEqual(Buffer.from('cover'));
  });

  it('returns no cover when the archive has no visible image', async () => {
    await writeArchive([{ name: 'notes.txt', data: Buffer.from('notes') }]);
    await expect(extractCbrCover(archive)).resolves.toBeNull();
  });

  it('returns nothing for a file that is not a RAR archive', async () => {
    await writeFile(archive, 'not a rar archive');
    await expect(extractCbrCover(archive)).resolves.toBeNull();
    await expect(extractCbrMetadata(archive)).resolves.toBeNull();
  });

  it('ignores a ComicInfo.xml too large to be one', async () => {
    await writeArchive([{ name: 'ComicInfo.xml', data: Buffer.concat([COMIC_INFO, Buffer.alloc(8 * 1024 * 1024, ' ')]) }]);
    await expect(extractCbrMetadata(archive)).resolves.toBeNull();
  });

  it('reads the cover and ComicInfo.xml of one import together and leaves nothing behind', async () => {
    await writeArchive([
      { name: '001.jpg', data: Buffer.from('cover') },
      { name: 'ComicInfo.xml', data: COMIC_INFO },
    ]);

    const parsed = await new ComicFormatExtractor('cbr').extract(archive);

    expect(parsed).toMatchObject({ title: 'Issue One', seriesName: 'Invincible', cover: Buffer.from('cover') });
    await expect(readdir(scratch)).resolves.toEqual([]);
  });

  it('never reads the whole archive into memory', async () => {
    await writeArchive([
      { name: '001.jpg', data: Buffer.from('cover') },
      { name: 'ComicInfo.xml', data: COMIC_INFO },
    ]);

    await new ComicFormatExtractor('cbr').extract(archive);

    const readPaths = vi.mocked(readFile).mock.calls.map(([path]) => path);
    expect(readPaths).toHaveLength(2);
    expect(readPaths).not.toContain(archive);
  });
});
