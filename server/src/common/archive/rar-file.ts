import { createExtractorFromFile, UnrarError } from 'node-unrar-js';

export type RarFileExtractor = Awaited<ReturnType<typeof createExtractorFromFile>>;

export interface RarFileOptions {
  filepath: string;
  /** Folder that extracted entries are written to. Not needed to list an archive. */
  targetPath?: string;
  /** The name an entry is written under inside `targetPath`. */
  filenameTransform?: (name: string) => string;
}

let previousUse: Promise<void> = Promise.resolve();

/**
 * Opens a RAR archive from disk, so memory use does not grow with the size of the archive.
 *
 * node-unrar-js has one WASM instance, and all of its file callbacks go to whichever extractor was
 * created last. Two callers that each create one before either has finished would write into each
 * other's folder, so archives are opened one at a time. `use` has to do all of its work, including
 * walking the lazy lists the extractor returns, before it returns.
 */
export function withRarFile<T>(options: RarFileOptions, use: (extractor: RarFileExtractor) => T): Promise<T> {
  const result = previousUse.then(async () => use(await createExtractorFromFile(options)));
  previousUse = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

export function isUnrarError(err: unknown): err is Error {
  if (typeof UnrarError === 'function' && err instanceof UnrarError) return true;
  if (!(err instanceof Error)) return false;
  const reason = (err as Error & { reason?: unknown }).reason;
  return typeof reason === 'string' && reason.startsWith('ERAR_');
}
