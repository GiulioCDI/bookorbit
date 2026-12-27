import { readFile } from 'fs/promises';
import { XMLParser } from 'fast-xml-parser';

import { decodeFb2Document } from '../../../common/utils/fb2-encoding.utils';
import { readLargeFb2Cover } from './fb2-large-file';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  textNodeName: '#text',
});

function attr(obj: unknown, key: string): string {
  if (obj == null || typeof obj !== 'object') return '';
  const v = (obj as Record<string, unknown>)[key];
  return typeof v === 'string' ? v : '';
}

function toArray(val: unknown): unknown[] {
  if (Array.isArray(val)) return val;
  if (val != null) return [val];
  return [];
}

function parseFictionBook(xml: string): Record<string, unknown> | undefined {
  const doc = parser.parse(xml) as Record<string, unknown>;
  return (doc['FictionBook'] ?? doc['fictionbook']) as Record<string, unknown> | undefined;
}

/** The id of the image the description's <coverpage> points at. */
function coverImageId(fb: Record<string, unknown> | undefined): string | null {
  const description = fb?.['description'] as Record<string, unknown> | undefined;
  const titleInfo = description?.['title-info'] as Record<string, unknown> | undefined;
  const coverpage = titleInfo?.['coverpage'] as Record<string, unknown> | undefined;
  if (!coverpage) return null;

  const firstImage = toArray(coverpage['image'])[0];
  const href = attr(firstImage, '@_href') || attr(firstImage, '@_l:href');
  return (href.startsWith('#') ? href.slice(1) : href) || null;
}

/**
 * Extract the cover image bytes from an FB2 file.
 * Finds the image referenced by <coverpage><image l:href="#id"/></coverpage>
 * and decodes the matching <binary id="id"> element.
 */
export async function extractFb2Cover(absolutePath: string): Promise<Buffer | null> {
  try {
    const large = await readLargeFb2Cover(absolutePath, (descriptionXml) => coverImageId(parseFictionBook(descriptionXml)));
    if (large) return large.cover;

    const fb = parseFictionBook(decodeFb2Document(await readFile(absolutePath)).text);
    const imageId = coverImageId(fb);
    if (!fb || !imageId) return null;

    // Find matching binary element
    const binary = toArray(fb['binary']).find((b) => attr(b, '@_id') === imageId);
    if (!binary) return null;

    const b64 = (binary as Record<string, unknown>)['#text'];
    if (typeof b64 !== 'string' || !b64.trim()) return null;

    return Buffer.from(b64.replace(/\s+/g, ''), 'base64');
  } catch {
    return null;
  }
}
