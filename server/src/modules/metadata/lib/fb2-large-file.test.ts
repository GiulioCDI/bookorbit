import { mkdtemp, rm, writeFile } from 'fs/promises';
import * as fsPromises from 'fs/promises';
import iconv from 'iconv-lite';
import { tmpdir } from 'os';
import { join } from 'path';
import { extractFb2Cover } from './cover-fb2';
import { FB2_WHOLE_READ_MAX_BYTES } from './fb2-large-file';
import { parseFb2File, readFb2IsbnHits } from './fb2-parser';

vi.mock('fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs/promises')>();
  return { ...actual, readFile: vi.fn(actual.readFile) };
});

const COVER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const FILLER = `<binary id="page" content-type="image/jpeg">${'QUJD'.repeat(FB2_WHOLE_READ_MAX_BYTES / 4)}</binary>`;

let dir: string;
let bookPath: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'bookorbit-fb2-large-test-'));
  bookPath = join(dir, 'book.fb2');
  vi.mocked(fsPromises.readFile).mockClear();
});

afterEach(() => rm(dir, { recursive: true, force: true }));

interface LargeFb2 {
  body?: string;
  coverId?: string;
  coverpage?: string;
  encoding?: string;
}

function largeFb2({
  body = '<p>Text</p>',
  coverId = 'cover.jpg',
  coverpage = `<coverpage><image l:href="#${coverId}"/></coverpage>`,
  encoding = 'utf-8',
}: LargeFb2) {
  const xml = `<?xml version="1.0" encoding="${encoding}"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">
<description><title-info><genre>sf</genre><author><first-name>Лев</first-name><last-name>Толстой</last-name></author>
<book-title>Война и мир</book-title>${coverpage}<sequence name="Собрание" number="4"/></title-info>
<publish-info><publisher>Эксмо</publisher><year>1999</year></publish-info></description>
<body><section>${body}</section></body>
${FILLER}<binary id="${coverId}" content-type="image/jpeg">
${COVER.toString('base64')}
</binary></FictionBook>`;
  return iconv.encode(xml, encoding);
}

describe('an FB2 too large to parse whole', () => {
  it.each(['utf-8', 'windows-1251'])('yields the same metadata and cover in %s, without reading the file whole', async (encoding) => {
    await writeFile(bookPath, largeFb2({ encoding, coverId: 'обложка.jpg', body: '<p>ISBN 978-0-306-40615-7</p>' }));

    expect(await parseFb2File(bookPath)).toMatchObject({
      title: 'Война и мир',
      authors: [{ name: 'Лев Толстой', sortName: 'Толстой, Лев' }],
      genres: ['sf'],
      seriesName: 'Собрание',
      seriesIndex: '4',
      publisher: 'Эксмо',
      publishedYear: 1999,
      isbn13: '9780306406157',
    });
    expect(await extractFb2Cover(bookPath)).toEqual(COVER);
    expect(fsPromises.readFile).not.toHaveBeenCalled();
  });

  it('finds an ISBN at the end of a long body, and none in the middle', async () => {
    const padding = '<p>слово</p>'.repeat(80_000);
    await writeFile(bookPath, largeFb2({ body: `${padding}<p>ISBN 978-0-306-40615-7</p>` }));
    expect(await readFb2IsbnHits(bookPath)).toMatchObject([{ value: '9780306406157' }]);

    await writeFile(bookPath, largeFb2({ body: `${padding}<p>ISBN 978-0-306-40615-7</p>${padding}` }));
    expect(await readFb2IsbnHits(bookPath)).toEqual([]);
  });

  it('has no cover when the description names none, or names a missing image', async () => {
    await writeFile(bookPath, largeFb2({ coverpage: '' }));
    expect(await extractFb2Cover(bookPath)).toBeNull();
    await writeFile(bookPath, largeFb2({ coverpage: '<coverpage><image l:href="#other.jpg"/></coverpage>' }));
    expect(await extractFb2Cover(bookPath)).toBeNull();
  });

  it('still reads one whole when its encoding hides the markup', async () => {
    await writeFile(bookPath, Buffer.concat([Buffer.from([0xff, 0xfe]), largeFb2({ encoding: 'utf-16le' })]));
    expect((await parseFb2File(bookPath))?.title).toBe('Война и мир');
    expect(fsPromises.readFile).toHaveBeenCalledTimes(1);
  });
});
