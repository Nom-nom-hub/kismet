# ADR-0010: Avatar uploads behind a local-disk adapter with sharp validation and re-encoding

- Status: Accepted
- Date: 2026-12-18
- Phase: 2

## Context

Members need a profile photo. The app must not store untrusted original files, must bound
size and dimensions, and should not require cloud storage or credentials in this phase. The
schema already has `profiles.avatar_url`. `sharp` was already a dependency for the brand
asset script.

## Decision

- **Storage adapter interface** in `apps/api/src/services/storage.ts`: `save(userId, buffer)`,
  `remove(url)`, `read(filename)`. Phase 2 ships `createLocalAvatarStorage`, writing under
  `UPLOAD_DIR/avatars` (default `./data/uploads`). An S3-compatible adapter can replace it
  later behind the same interface.
- **Upload endpoint**: `POST /api/v1/me/avatar`, multipart field `avatar`, authenticated and
  CSRF-protected. `@fastify/multipart` limits the file to `LIMITS.avatarMaxBytes` (2 MB).
- **Validation and re-encode**: the MIME type must start with `image/` (else 415). sharp
  decodes the buffer with a pixel limit of `4096 × 4096`; the format must be JPEG, PNG, WebP,
  GIF or AVIF; width and height must each be between 64 and 4096 px. The image is then
  auto-rotated, resized to 512 × 512 with `fit: cover` (`position: attention`) and encoded as
  WebP quality 82. **Only the re-encoded bytes are stored**: metadata/EXIF and any original
  file content are discarded.
- **Filenames and serving**: random filename `<userId>-<6 random bytes hex>.webp`; served by
  `GET /api/v1/files/avatars/:filename` as `image/webp` with
  `Cache-Control: public, max-age=31536000, immutable`. The route validates the filename
  pattern and never accepts paths.
- **Lifecycle**: replacing an avatar, removing it (`DELETE /me/avatar`) or deleting the
  account deletes the previous file. `profiles.avatar_url` stores the API-relative URL
  (`/api/v1/files/avatars/<file>`).

## Alternatives considered

- **Store the uploaded original:** rejected — EXIF/location leaks, oversize files, polyglot
  and parser attack surface.
- **Base64 JSON upload:** simpler client, but larger payloads and weaker streaming limits.
- **S3-compatible object storage now:** needs credentials and a bucket; the adapter boundary
  keeps this a drop-in change.

## Consequences

- Old avatar files replaced by a different format/extension cannot exist because every file is
  WebP; the old URL is removed on replace/remove/delete.
- In a multi-instance deployment the local disk is not shared; move to object storage (same
  interface) before horizontal scaling.
- Upload validation and serving are covered by the API integration test (valid PNG → 512×512
  WebP served; non-image 400; wrong MIME 415; 16 px image 400; remove → 404).
