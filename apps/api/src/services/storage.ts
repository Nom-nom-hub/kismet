import { randomBytes } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import sharp, { type Metadata } from 'sharp';
import type { ServerConfig } from '@kismet/config';
import { LIMITS } from '@kismet/shared';

export const AVATAR_URL_PREFIX = '/api/v1/files/avatars/';
const AVATAR_FILENAME = /^[a-zA-Z0-9_-]{8,80}\.webp$/;
const ACCEPTED_FORMATS = new Set(['jpeg', 'png', 'webp', 'gif', 'avif']);

export class AvatarValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AvatarValidationError';
  }
}

export interface StoredAvatar {
  url: string;
  filename: string;
}

export interface AvatarStorage {
  save(userId: string, input: Buffer): Promise<StoredAvatar>;
  remove(url: string | null): Promise<void>;
  read(filename: string): Promise<{ data: Buffer; contentType: string } | null>;
}

/**
 * Local-disk avatar storage adapter. Uploads are decoded, checked and re-encoded
 * to a 512x512 WebP with sharp, so the stored file never contains the original
 * bytes (no EXIF, no polyglot files, no oversized images).
 */
export function createLocalAvatarStorage(config: ServerConfig): AvatarStorage {
  const avatarDir = resolve(config.UPLOAD_DIR, 'avatars');

  return {
    async save(userId, input) {
      if (input.length === 0) throw new AvatarValidationError('The uploaded file is empty.');
      if (input.length > LIMITS.avatarMaxBytes) {
        throw new AvatarValidationError('Images must be 2 MB or smaller.');
      }

      let metadata: Metadata;
      try {
        metadata = await sharp(input, {
          limitInputPixels: LIMITS.avatarMaxDimension * LIMITS.avatarMaxDimension,
          failOn: 'error',
        }).metadata();
      } catch {
        throw new AvatarValidationError('The uploaded file is not a readable image.');
      }

      if (!metadata.format || !ACCEPTED_FORMATS.has(metadata.format)) {
        throw new AvatarValidationError('Use a JPEG, PNG, WebP, GIF or AVIF image.');
      }
      const width = metadata.width ?? 0;
      const height = metadata.height ?? 0;
      if (
        width < LIMITS.avatarMinDimension ||
        height < LIMITS.avatarMinDimension ||
        width > LIMITS.avatarMaxDimension ||
        height > LIMITS.avatarMaxDimension
      ) {
        throw new AvatarValidationError(
          `Images must be between ${LIMITS.avatarMinDimension} and ${LIMITS.avatarMaxDimension} pixels on each side.`,
        );
      }

      let output: Buffer;
      try {
        output = await sharp(input, {
          limitInputPixels: LIMITS.avatarMaxDimension * LIMITS.avatarMaxDimension,
          failOn: 'error',
        })
          .rotate()
          .resize(LIMITS.avatarOutputSize, LIMITS.avatarOutputSize, {
            fit: 'cover',
            position: 'attention',
          })
          .webp({ quality: 82 })
          .toBuffer();
      } catch {
        throw new AvatarValidationError('The image could not be processed.');
      }

      const filename = `${userId}-${randomBytes(6).toString('hex')}.webp`;
      await mkdir(avatarDir, { recursive: true });
      await writeFile(join(avatarDir, filename), output);
      return { url: `${AVATAR_URL_PREFIX}${filename}`, filename };
    },

    async remove(url) {
      if (!url || !url.startsWith(AVATAR_URL_PREFIX)) return;
      const filename = url.slice(AVATAR_URL_PREFIX.length);
      if (!AVATAR_FILENAME.test(filename)) return;
      try {
        await unlink(join(avatarDir, filename));
      } catch {
        // Already gone: nothing to do.
      }
    },

    async read(filename) {
      if (!AVATAR_FILENAME.test(filename)) return null;
      try {
        const data = await readFile(join(avatarDir, filename));
        return { data, contentType: 'image/webp' };
      } catch {
        return null;
      }
    },
  };
}
