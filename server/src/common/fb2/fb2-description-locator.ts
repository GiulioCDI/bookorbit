import type { FileHandle } from 'fs/promises';

import { decodeFb2, detectFb2Encoding, encodeFb2, type Fb2Encoding } from '../utils/fb2-encoding.utils';
import { Fb2StructureError, findElementClose, findTagEnd } from './fb2-element-scanner';

/**
 * Metadata lives in the <description> element at the very start of an FB2 file,
 * so only a leading window is decoded instead of the whole book.
 */
const HEAD_WINDOW_BYTES = 256 * 1024;
const MAX_HEAD_WINDOW_BYTES = 8 * 1024 * 1024;

export type Fb2DescriptionLocation = {
  startByte: number;
  endByte: number;
  descriptionXml: string;
  xlinkPrefix: string;
};

export async function readFb2Encoding(handle: FileHandle, fileSize: number): Promise<Fb2Encoding> {
  const length = Math.min(1024, Math.max(fileSize, 1));
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, 0);
  return detectFb2Encoding(buffer.subarray(0, bytesRead));
}

/**
 * Reads a leading window and resolves the byte span of <description>. The window
 * grows when the block is unusually large (for example a very long annotation)
 * and gives up rather than buffering an entire book.
 */
export async function locateFb2Description(handle: FileHandle, fileSize: number, encoding: Fb2Encoding): Promise<Fb2DescriptionLocation | null> {
  for (let windowBytes = HEAD_WINDOW_BYTES; ; windowBytes *= 4) {
    const length = Math.min(windowBytes, fileSize);
    const buffer = Buffer.alloc(Math.max(length, 1));
    const { bytesRead } = await handle.read(buffer, 0, length, 0);
    const headText = decodeFb2(buffer.subarray(0, bytesRead), encoding);

    const descriptionAt = headText.search(/<description[\s>]/);
    if (descriptionAt < 0) {
      if (length >= fileSize || windowBytes >= MAX_HEAD_WINDOW_BYTES) return null;
      continue;
    }

    const bodyAt = headText.search(/<body[\s>]/);
    if (bodyAt >= 0 && bodyAt < descriptionAt) {
      throw new Fb2StructureError('body precedes description');
    }

    let endOffset: number;
    try {
      const contentStart = findTagEnd(headText, descriptionAt) + 1;
      endOffset = findTagEnd(headText, findElementClose(headText, 'description', contentStart)) + 1;
    } catch (error) {
      const exhausted = length >= fileSize || windowBytes >= MAX_HEAD_WINDOW_BYTES;
      if (exhausted) throw error;
      continue;
    }

    const xlinkPrefix = headText.match(/xmlns:([\w.-]+)\s*=\s*["']http:\/\/www\.w3\.org\/1999\/xlink["']/)?.[1] ?? 'l';

    return {
      startByte: encodeFb2(headText.slice(0, descriptionAt), encoding).length,
      endByte: encodeFb2(headText.slice(0, endOffset), encoding).length,
      descriptionXml: headText.slice(descriptionAt, endOffset),
      xlinkPrefix,
    };
  }
}
