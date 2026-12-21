import { describe, it, expect } from 'vitest';
import {
  buildTrackerImageStoragePath,
  extractStoragePathFromUrl,
  getSafeImageExtension,
  isOwnedTrackerImagePath,
  isValidUuid,
  parseBackfillBatchSize,
} from '../_shared/tracker-image-storage';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222';
const TRACKER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_TRACKER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('tracker-image-storage helpers', () => {
  describe('isValidUuid', () => {
    it('accepts canonical UUIDs regardless of case', () => {
      expect(isValidUuid(USER_ID)).toBe(true);
      expect(isValidUuid(TRACKER_ID.toUpperCase())).toBe(true);
    });

    it('rejects path traversal, empty, malformed, and non-string values', () => {
      expect(isValidUuid('../other-user/secret')).toBe(false);
      expect(isValidUuid(`${TRACKER_ID}/../evil`)).toBe(false);
      expect(isValidUuid('tracker-123')).toBe(false);
      expect(isValidUuid('')).toBe(false);
      expect(isValidUuid(null)).toBe(false);
      expect(isValidUuid(12345)).toBe(false);
    });
  });

  describe('getSafeImageExtension', () => {
    it('maps allowlisted image MIME types', () => {
      expect(getSafeImageExtension('image/png')).toBe('png');
      expect(getSafeImageExtension('image/jpeg')).toBe('jpg');
      expect(getSafeImageExtension('image/jpg')).toBe('jpg');
      expect(getSafeImageExtension('IMAGE/WEBP; charset=binary')).toBe('webp');
    });

    it('rejects unsafe or unknown MIME types', () => {
      expect(getSafeImageExtension('image/svg+xml')).toBeNull();
      expect(getSafeImageExtension('text/html')).toBeNull();
      expect(getSafeImageExtension('image/png/../../evil')).toBeNull();
      expect(getSafeImageExtension(undefined)).toBeNull();
    });
  });

  describe('buildTrackerImageStoragePath', () => {
    it('constructs a user-scoped storage path from validated UUIDs', () => {
      expect(buildTrackerImageStoragePath(USER_ID, TRACKER_ID, 'png', 1700000000000)).toBe(
        `${USER_ID}/${TRACKER_ID}-1700000000000.png`,
      );
    });

    it('throws when userId or trackerId is not a valid UUID', () => {
      expect(() => buildTrackerImageStoragePath('../bad', TRACKER_ID, 'png')).toThrow(/userId/i);
      expect(() => buildTrackerImageStoragePath(USER_ID, '../bad', 'png')).toThrow(/trackerId/i);
    });
  });

  describe('parseBackfillBatchSize', () => {
    it('clamps batch size strictly to [1, 10]', () => {
      expect(parseBackfillBatchSize(3)).toBe(3);
      expect(parseBackfillBatchSize(3.9)).toBe(3);
      expect(parseBackfillBatchSize(0)).toBe(1);
      expect(parseBackfillBatchSize(-50)).toBe(1);
      expect(parseBackfillBatchSize(9999)).toBe(10);
      expect(parseBackfillBatchSize(10)).toBe(10);
    });

    it('falls back to default for non-numeric or non-finite values', () => {
      expect(parseBackfillBatchSize(undefined)).toBe(5);
      expect(parseBackfillBatchSize(null)).toBe(5);
      expect(parseBackfillBatchSize('100')).toBe(5);
      expect(parseBackfillBatchSize(Number.NaN)).toBe(5);
      expect(parseBackfillBatchSize(Number.POSITIVE_INFINITY)).toBe(5);
    });
  });

  describe('extractStoragePathFromUrl', () => {
    it('extracts paths from signed and public tracker-images URLs', () => {
      const signed = `https://example.supabase.co/storage/v1/object/sign/tracker-images/${USER_ID}/${TRACKER_ID}-123.png?token=abc`;
      expect(extractStoragePathFromUrl(signed)).toBe(`${USER_ID}/${TRACKER_ID}-123.png`);

      const legacyPublic = `https://example.supabase.co/storage/v1/object/public/tracker-images/tracker-${TRACKER_ID}-123.png`;
      expect(extractStoragePathFromUrl(legacyPublic)).toBe(`tracker-${TRACKER_ID}-123.png`);
    });

    it('rejects other buckets, invalid URLs, and path traversal', () => {
      expect(
        extractStoragePathFromUrl(
          `https://example.supabase.co/storage/v1/object/sign/other-bucket/${USER_ID}/a.png`,
        ),
      ).toBeNull();
      expect(
        extractStoragePathFromUrl(
          'https://example.supabase.co/storage/v1/object/sign/tracker-images/..%2Fsecret.png',
        ),
      ).toBeNull();
      expect(extractStoragePathFromUrl('not-a-url')).toBeNull();
      expect(extractStoragePathFromUrl(null)).toBeNull();
    });
  });

  describe('isOwnedTrackerImagePath', () => {
    const ownedTrackers = new Set([TRACKER_ID]);

    it('allows user-scoped paths and legacy root paths belonging to the user', () => {
      expect(isOwnedTrackerImagePath(`${USER_ID}/${TRACKER_ID}-123.png`, USER_ID, ownedTrackers)).toBe(true);
      expect(isOwnedTrackerImagePath(`tracker-${TRACKER_ID}-123.png`, USER_ID, ownedTrackers)).toBe(true);
    });

    it('rejects cross-tenant paths and traversal attempts', () => {
      expect(isOwnedTrackerImagePath(`${OTHER_USER_ID}/${OTHER_TRACKER_ID}-123.png`, USER_ID, ownedTrackers)).toBe(false);
      expect(isOwnedTrackerImagePath(`tracker-${OTHER_TRACKER_ID}-123.png`, USER_ID, ownedTrackers)).toBe(false);
      expect(isOwnedTrackerImagePath(`${USER_ID}/../${OTHER_USER_ID}/a.png`, USER_ID, ownedTrackers)).toBe(false);
      expect(isOwnedTrackerImagePath(`/${USER_ID}/a.png`, USER_ID, ownedTrackers)).toBe(false);
    });
  });
});
