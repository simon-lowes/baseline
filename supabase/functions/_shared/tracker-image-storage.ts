/**
 * Shared validation and storage-path helpers for tracker images.
 *
 * Pure TypeScript (no Deno-only imports) so both Supabase Edge Functions
 * and Vitest unit tests can import and verify this module directly.
 */

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AllowedImageExtension = 'png' | 'jpg' | 'webp';

const MIME_TO_EXTENSION = new Map<string, AllowedImageExtension>([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/webp', 'webp'],
]);

export const DEFAULT_BACKFILL_BATCH_SIZE = 5;
export const MAX_BACKFILL_BATCH_SIZE = 10;

/**
 * Returns true if value is a canonical UUID string.
 */
export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

/**
 * Maps an image MIME type to a strictly allowlisted file extension.
 * Returns null for any unsupported or malformed MIME type.
 */
export function getSafeImageExtension(mimeType: unknown): AllowedImageExtension | null {
  if (typeof mimeType !== 'string') return null;
  const normalized = mimeType.split(';')[0].trim().toLowerCase();
  return MIME_TO_EXTENSION.get(normalized) ?? null;
}

/**
 * Builds a user-scoped storage path for a tracker image:
 *   `<userId>/<trackerId>-<timestamp>.<ext>`
 *
 * Strictly validates that both userId and trackerId are UUIDs to prevent
 * path traversal or cross-user path collisions.
 */
export function buildTrackerImageStoragePath(
  userId: string,
  trackerId: string,
  extension: AllowedImageExtension,
  timestamp: number = Date.now(),
): string {
  if (!isValidUuid(userId)) {
    throw new Error('Invalid userId: expected UUID');
  }
  if (!isValidUuid(trackerId)) {
    throw new Error('Invalid trackerId: expected UUID');
  }
  const safeTimestamp = Number.isFinite(timestamp) && timestamp >= 0 ? Math.trunc(timestamp) : Date.now();
  return `${userId}/${trackerId}-${safeTimestamp}.${extension}`;
}

/**
 * Clamps and validates the backfill batchSize parameter to [1, maxSize].
 */
export function parseBackfillBatchSize(
  value: unknown,
  defaultSize: number = DEFAULT_BACKFILL_BATCH_SIZE,
  maxSize: number = MAX_BACKFILL_BATCH_SIZE,
): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const truncated = Math.trunc(value);
    if (truncated < 1) return 1;
    if (truncated > maxSize) return maxSize;
    return truncated;
  }
  return defaultSize;
}

/**
 * Extracts a Supabase Storage object path from a signed/public/authenticated URL
 * for the specified bucket. Returns null if the URL does not match or contains
 * unsafe path segments.
 */
export function extractStoragePathFromUrl(
  imageUrl: string | null | undefined,
  bucketName: string = 'tracker-images',
): string | null {
  if (!imageUrl || typeof imageUrl !== 'string') return null;

  let parsed: URL;
  try {
    parsed = new URL(imageUrl);
  } catch {
    return null;
  }

  const match = parsed.pathname.match(
    /^\/storage\/v1\/object\/(?:sign|public|authenticated)\/([^/]+)\/(.+)$/,
  );
  if (!match) return null;

  const [, bucket, rawPath] = match;
  if (bucket !== bucketName) return null;

  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return null;
  }

  if (
    !decoded ||
    decoded.startsWith('/') ||
    decoded.includes('\\') ||
    decoded.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')
  ) {
    return null;
  }

  return decoded;
}

/**
 * Verifies that a storage object path belongs to the given user (either under
 * `<userId>/...` or a legacy root-level `tracker-<ownedTrackerId>-...` object).
 * Prevents cross-tenant storage deletion even if a tracker's image_url column
 * was tampered with.
 */
export function isOwnedTrackerImagePath(
  storagePath: string,
  userId: string,
  ownedTrackerIds: Iterable<string>,
): boolean {
  if (!storagePath || !isValidUuid(userId)) return false;
  if (
    storagePath.startsWith('/') ||
    storagePath.includes('\\') ||
    storagePath.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')
  ) {
    return false;
  }

  // New user-scoped path: <userId>/<filename>
  if (storagePath.startsWith(`${userId}/`)) {
    return true;
  }

  // Legacy root-level path: tracker-<trackerId>-<timestamp>.<ext>
  if (!storagePath.includes('/')) {
    for (const trackerId of ownedTrackerIds) {
      if (isValidUuid(trackerId) && storagePath.startsWith(`tracker-${trackerId}-`)) {
        return true;
      }
    }
  }

  return false;
}
