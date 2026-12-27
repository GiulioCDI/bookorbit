import { crc32 } from 'zlib';

export interface RarTestEntry {
  name: string;
  data: Buffer;
}

const MARKER = Buffer.from([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00]);
const ARCHIVE_HEADER = 0x73;
const FILE_HEADER = 0x74;
const END_OF_ARCHIVE = 0x7b;
const STORED = 0x30;

function block(type: number, flags: number, body: Buffer): Buffer {
  const header = Buffer.alloc(7 + body.length);
  header[2] = type;
  header.writeUInt16LE(flags, 3);
  header.writeUInt16LE(header.length, 5);
  body.copy(header, 7);
  header.writeUInt16LE(crc32(header.subarray(2)) & 0xffff, 0);
  return header;
}

/** A RAR 4 archive with uncompressed entries, for tests that need one the real library will read. */
export function buildTestRar(entries: RarTestEntry[]): Buffer {
  const parts = [MARKER, block(ARCHIVE_HEADER, 0, Buffer.alloc(6))];
  for (const { name, data } of entries) {
    const nameBytes = Buffer.from(name);
    const body = Buffer.alloc(25 + nameBytes.length);
    body.writeUInt32LE(data.length, 0);
    body.writeUInt32LE(data.length, 4);
    body[8] = 3;
    body.writeUInt32LE(crc32(data), 9);
    body[17] = 20;
    body[18] = STORED;
    body.writeUInt16LE(nameBytes.length, 19);
    body.writeUInt32LE(0x81a4, 21);
    nameBytes.copy(body, 25);
    parts.push(block(FILE_HEADER, 0x8000, body), data);
  }
  parts.push(block(END_OF_ARCHIVE, 0x4000, Buffer.alloc(0)));
  return Buffer.concat(parts);
}
