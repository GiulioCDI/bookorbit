import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { writeTestSevenZip } from '../../../common/archive/sevenzip-test-archive';
import { getSevenZip } from '../../../common/sevenzip';
import { extractCb7Metadata } from './cbz-metadata';
import { extractCb7Cover } from './cover-cb7';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'bookorbit-cb7-test-'));
});

afterEach(() => rm(dir, { recursive: true, force: true }));

async function comic(files: Record<string, string | Buffer>, args?: string[]): Promise<string> {
  const path = join(dir, 'book.cb7');
  await writeTestSevenZip(path, files, args);
  return path;
}

describe('extractCb7Cover', () => {
  it('returns the first image in natural file name order, whatever folder it is in', async () => {
    const path = await comic({ 'a/10.jpg': 'ten', 'b/2.jpg': 'two', 'c/readme.txt': 'text' });
    expect((await extractCb7Cover(path))?.toString()).toBe('two');
  });

  it('reads an entry whose name has characters 7-Zip treats specially', async () => {
    const path = await comic({ '@-ページ [1] é.jpg': 'cover', 'z.jpg': 'last' });
    expect((await extractCb7Cover(path))?.toString()).toBe('cover');
  });

  it('skips hidden files', async () => {
    const path = await comic({ '__MACOSX/._1.jpg': 'junk', '.thumb.jpg': 'junk', '1.jpg': 'cover' });
    expect((await extractCb7Cover(path))?.toString()).toBe('cover');
  });

  it('returns null without images', async () => {
    expect(await extractCb7Cover(await comic({ 'notes.txt': 'text' }))).toBeNull();
  });

  it('returns null for a damaged, encrypted or missing archive, and still reads the next one', async () => {
    const damaged = join(dir, 'damaged.cb7');
    await writeFile(damaged, 'not a 7z');
    expect(await extractCb7Cover(damaged)).toBeNull();
    expect(await extractCb7Cover(join(dir, 'missing.cb7'))).toBeNull();
    const encrypted = join(dir, 'encrypted.cb7');
    await writeTestSevenZip(encrypted, { '1.jpg': 'cover' }, ['-psecret', '-mhe=on']);
    expect(await extractCb7Cover(encrypted)).toBeNull();
    expect((await extractCb7Cover(await comic({ '1.jpg': 'cover' })))?.toString()).toBe('cover');
  });

  it('never copies the archive or its other pages into memory, and leaves nothing behind', async () => {
    const path = await comic({ '1.jpg': 'cover', '2.jpg': Buffer.alloc(1024 * 1024, 1) }, ['-mx0']);
    const { FS } = await getSevenZip();
    const before = FS.readdir('/');
    const write = vi.spyOn(FS, 'write');
    const read = vi.spyOn(FS, 'readFile');

    expect((await extractCb7Cover(path))?.toString()).toBe('cover');

    expect(write.mock.calls.every(([, , , length]) => length < 1024)).toBe(true);
    expect(read).toHaveBeenCalledTimes(1);
    expect(FS.readdir('/')).toEqual(before);
    vi.restoreAllMocks();
  });
});

describe('extractCb7Metadata', () => {
  it('reads ComicInfo.xml from the root in any case', async () => {
    const path = await comic({ '1.jpg': 'cover', 'comicinfo.XML': '<ComicInfo><Title>CB7 Comic</Title></ComicInfo>' });
    expect((await extractCb7Metadata(path))?.title).toBe('CB7 Comic');
  });

  it('returns null when the archive has none, or cannot be read', async () => {
    expect(await extractCb7Metadata(await comic({ '1.jpg': 'cover' }))).toBeNull();
    expect(await extractCb7Metadata(join(dir, 'missing.cb7'))).toBeNull();
  });

  it('reads two archives at once without mixing them up', async () => {
    const paths = ['one', 'two', 'three'].map((name) => join(dir, `${name}.cb7`));
    for (const [index, path] of paths.entries()) {
      await writeTestSevenZip(path, { 'p.jpg': `cover ${index}`, 'ComicInfo.xml': `<ComicInfo><Title>Book ${index}</Title></ComicInfo>` });
    }
    const results = await Promise.all(paths.map((path) => Promise.all([extractCb7Metadata(path), extractCb7Cover(path)])));
    expect(results.map(([meta, cover]) => [meta?.title, cover?.toString()])).toEqual([0, 1, 2].map((index) => [`Book ${index}`, `cover ${index}`]));
  });
});
