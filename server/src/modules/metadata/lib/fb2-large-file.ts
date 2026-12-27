import { open, stat, type FileHandle } from 'fs/promises';

import { MAX_BUFFERED_METADATA_BYTES } from '../../../common/constants/upload.constants';
import { findBinarySpan, findFirstBinaryOffset } from '../../../common/fb2/fb2-binary-locator';
import { locateFb2Description, readFb2Encoding } from '../../../common/fb2/fb2-description-locator';
import { decodeFb2, encodeFb2, isFb2EncodingSupported, type Fb2Encoding } from '../../../common/utils/fb2-encoding.utils';
import { readFileRange } from '../../../common/utils/read-file-range';

/**
 * Parsing an FB2 whole costs several times its size in memory and holds up the server while it
 * runs. Nearly all of a file past this size is embedded images, so only the needed parts are read.
 */
export const FB2_WHOLE_READ_MAX_BYTES = 16 * 1024 * 1024;

// Four bytes is the longest character of any encoding read here, so these always cover the
// 200,000 and 100,000 characters the ISBN scan looks at.
const BODY_FRONT_BYTES = 800_000;
const BODY_BACK_BYTES = 400_000;
const MAX_COVER_ELEMENT_BYTES = 64 * 1024 * 1024;

interface OpenFb2 {
  handle: FileHandle;
  size: number;
  encoding: Fb2Encoding;
  descriptionEnd: number;
  /** The description alone, wrapped so it parses as a document. */
  descriptionXml: string;
}

/**
 * Runs `use` on a file too large to parse whole. Null for one that should be: a small file, or one
 * whose encoding hides the markup from a byte search, as long as it can still be held in memory.
 */
async function withLargeFb2<T>(absolutePath: string, use: (file: OpenFb2) => Promise<T>): Promise<T | null> {
  const { size } = await stat(absolutePath);
  if (size <= FB2_WHOLE_READ_MAX_BYTES) return null;

  const handle = await open(absolutePath, 'r');
  try {
    const encoding = await readFb2Encoding(handle, size);
    if (!isFb2EncodingSupported(encoding)) {
      if (size <= MAX_BUFFERED_METADATA_BYTES) return null;
      throw new Error('FB2 is too large to read in its encoding');
    }
    const description = await locateFb2Description(handle, size, encoding);
    if (!description) throw new Error('FB2 has no description');
    return await use({
      handle,
      size,
      encoding,
      descriptionEnd: description.endByte,
      descriptionXml: `<FictionBook>${description.descriptionXml}</FictionBook>`,
    });
  } finally {
    await handle.close();
  }
}

/** The description and the start and end of the body of a large FB2, or null when it is to be read whole. */
export function readLargeFb2Text(absolutePath: string): Promise<{ descriptionXml: string; bodyXml: string } | null> {
  return withLargeFb2(absolutePath, async ({ handle, size, encoding, descriptionEnd, descriptionXml }) => {
    const bodyEnd = (await findFirstBinaryOffset(handle, descriptionEnd, size)) ?? size;
    const read = async (from: number, to: number) => decodeFb2(await readFileRange(handle, from, to - from), encoding);
    const bodyXml =
      bodyEnd - descriptionEnd <= BODY_FRONT_BYTES + BODY_BACK_BYTES
        ? await read(descriptionEnd, bodyEnd)
        : (await read(descriptionEnd, descriptionEnd + BODY_FRONT_BYTES)) + (await read(bodyEnd - BODY_BACK_BYTES, bodyEnd));
    return { descriptionXml, bodyXml };
  });
}

/**
 * The cover of a large FB2, where `findCoverId` names the image its description points at. Null when
 * the file is to be read whole; `cover` is null when it has none.
 */
export function readLargeFb2Cover(
  absolutePath: string,
  findCoverId: (descriptionXml: string) => string | null,
): Promise<{ cover: Buffer | null } | null> {
  return withLargeFb2(absolutePath, async ({ handle, size, encoding, descriptionEnd, descriptionXml }) => {
    const id = findCoverId(descriptionXml);
    if (!id) return { cover: null };
    // The search compares raw bytes read as latin1, so the id has to be in that form too.
    const span = await findBinarySpan(handle, encodeFb2(id, encoding).toString('latin1'), descriptionEnd, size);
    if (!span || span.end - span.start > MAX_COVER_ELEMENT_BYTES) return { cover: null };
    const element = (await readFileRange(handle, span.start, span.end - span.start)).toString('latin1');
    const cover = Buffer.from(element.slice(element.indexOf('>') + 1, element.lastIndexOf('<')), 'base64');
    return { cover: cover.length > 0 ? cover : null };
  });
}
