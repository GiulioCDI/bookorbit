import { collectMobiIsbnHits, decompressPalmDoc, readMobiTextWindows, type MobiRecords } from './mobi-text';

const ISBN_13 = '9780306406157';
const ISBN_HUMAN = '978-0-306-40615-7';

interface MobiTextOptions {
  compression?: number;
  encryption?: number;
  encoding?: number;
  extraFlags?: number;
}

/** A record 0 header and the given text records, read the way the parser reads them from a file. */
function buildMobi(records: Buffer[], options: MobiTextOptions = {}): { rec0: Buffer; book: MobiRecords } {
  const headerLength = 0xe8;
  const rec0 = Buffer.alloc(16 + headerLength);
  rec0.writeUInt16BE(options.compression ?? 1, 0);
  rec0.writeUInt16BE(records.length, 8);
  rec0.writeUInt16BE(4096, 10);
  rec0.writeUInt16BE(options.encryption ?? 0, 12);
  rec0.write('MOBI', 16, 'ascii');
  rec0.writeUInt32BE(headerLength, 20);
  rec0.writeUInt32BE(options.encoding ?? 65001, 28);
  rec0.writeUInt16BE(options.extraFlags ?? 0, 0xf2);

  const all = [rec0, ...records];
  const read = (index: number, maxBytes: number) => Promise.resolve(all[index].subarray(0, maxBytes));
  return { rec0, book: { count: all.length, read } };
}

function html(text: string): Buffer {
  return Buffer.from(`<html><body><p>${text}</p></body></html>`, 'utf8');
}

describe('decompressPalmDoc', () => {
  it('copies literals and expands a back-reference', () => {
    expect(decompressPalmDoc(Buffer.from([0x61, 0x62, 0x63, 0x80, 0x18])).toString('latin1')).toBe('abcabc');
  });

  it('expands a space-plus-character byte', () => {
    expect(decompressPalmDoc(Buffer.from([0x61, 0xc1])).toString('latin1')).toBe('a A');
  });

  it('copies a literal run of high bytes', () => {
    expect([...decompressPalmDoc(Buffer.from([0x02, 0xe9, 0xe8]))]).toEqual([0xe9, 0xe8]);
  });

  it('stops at a back-reference to before the start of the output', () => {
    expect(decompressPalmDoc(Buffer.from([0x61, 0x80, 0x18, 0x62])).toString('latin1')).toBe('a');
  });
});

describe('readMobiTextWindows', () => {
  it('reads uncompressed text records', async () => {
    const { rec0, book } = buildMobi([html(`ISBN ${ISBN_HUMAN}`)]);
    expect(await collectMobiIsbnHits(rec0, book)).toMatchObject([{ value: ISBN_13, labeled: true }]);
  });

  it('reads PalmDOC text records', async () => {
    const { rec0, book } = buildMobi([html(`Copyright. ISBN ${ISBN_HUMAN}`)], { compression: 2 });
    expect(await collectMobiIsbnHits(rec0, book)).toMatchObject([{ value: ISBN_13, labeled: true }]);
  });

  it('finds an ISBN split across two records', async () => {
    const { rec0, book } = buildMobi([Buffer.from('<p>ISBN 978-0-306-'), Buffer.from('40615-7</p>')]);
    expect(await collectMobiIsbnHits(rec0, book)).toMatchObject([{ value: ISBN_13 }]);
  });

  it('strips trailing entries before reading the text', async () => {
    const indexEntry = Buffer.from([0x37, 0x37, 0x83]);
    const multibyte = Buffer.from([0x30]);
    const { rec0, book } = buildMobi([Buffer.concat([Buffer.from(`ISBN ${ISBN_HUMAN}`), multibyte, indexEntry])], { extraFlags: 0b11 });
    expect(await collectMobiIsbnHits(rec0, book)).toMatchObject([{ value: ISBN_13, labeled: true }]);
  });

  it('decodes CP1252 text', async () => {
    const { rec0, book } = buildMobi([Buffer.from([0x63, 0x61, 0x66, 0xe9])], { encoding: 1252 });
    expect(await readMobiTextWindows(rec0, book)).toEqual(['café']);
  });

  it('reads only the front and back records of a long book', async () => {
    const records = Array.from({ length: 40 }, (_, index) => html(index === 25 ? `ISBN ${ISBN_HUMAN}` : `page ${index}`));
    const middle = buildMobi(records);
    expect(await collectMobiIsbnHits(middle.rec0, middle.book)).toEqual([]);

    records[35] = html(`ISBN ${ISBN_HUMAN}`);
    const back = buildMobi(records);
    expect(await collectMobiIsbnHits(back.rec0, back.book)).toMatchObject([{ value: ISBN_13 }]);
  });

  it('returns null for an encrypted book', async () => {
    const { rec0, book } = buildMobi([html(`ISBN ${ISBN_HUMAN}`)], { encryption: 2 });
    expect(await readMobiTextWindows(rec0, book)).toBeNull();
  });

  it('returns null for HUFF/CDIC compression', async () => {
    const { rec0, book } = buildMobi([html(`ISBN ${ISBN_HUMAN}`)], { compression: 17480 });
    expect(await collectMobiIsbnHits(rec0, book)).toBeNull();
  });

  it('returns no passages for a book without text records', async () => {
    const { rec0, book } = buildMobi([]);
    expect(await readMobiTextWindows(rec0, book)).toEqual([]);
  });
});
