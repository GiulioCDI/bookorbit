import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { extractFb2Cover } from './cover-fb2';

let dir: string;
let bookPath: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'bookorbit-fb2-cover-test-'));
  bookPath = join(dir, 'book.fb2');
});

afterAll(() => rm(dir, { recursive: true, force: true }));

describe('extractFb2Cover', () => {
  it('extracts and decodes cover binary referenced by coverpage image href', async () => {
    const xml = `
      <FictionBook>
        <description>
          <title-info>
            <coverpage><image l:href="#img1" /></coverpage>
          </title-info>
        </description>
        <binary id="img1">AQIDBA==</binary>
      </FictionBook>
    `;
    await writeFile(bookPath, Buffer.from(xml, 'utf8'));

    await expect(extractFb2Cover(bookPath)).resolves.toEqual(Buffer.from([1, 2, 3, 4]));
  });

  it('returns null when coverpage or referenced binary is missing', async () => {
    await writeFile(bookPath, Buffer.from('<FictionBook><description><title-info /></description></FictionBook>'));
    await expect(extractFb2Cover(bookPath)).resolves.toBeNull();
  });

  it('returns null on malformed XML', async () => {
    await writeFile(bookPath, Buffer.from('<not xml'));
    await expect(extractFb2Cover(bookPath)).resolves.toBeNull();
  });
});
