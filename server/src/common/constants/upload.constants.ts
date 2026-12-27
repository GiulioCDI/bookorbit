export const DEFAULT_MAX_UPLOAD_SIZE_MB = 4_096;
export const HARD_MAX_UPLOAD_SIZE_MB = 4_096;
export const HARD_MAX_UPLOAD_BYTES = HARD_MAX_UPLOAD_SIZE_MB * 1_024 * 1_024;
export { UPLOAD_CHUNK_SIZE_BYTES } from '@bookorbit/types';
export const UPLOAD_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1_000;
export const UPLOAD_SESSION_RETENTION_MS = 30 * 24 * 60 * 60 * 1_000;
/** The largest book file any metadata reader may hold in memory. Past it, only the needed parts are read. */
export const MAX_BUFFERED_METADATA_BYTES = 128 * 1_024 * 1_024;
