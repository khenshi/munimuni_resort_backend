# Milestone 11 Plan: Media and Profile Images

## Status

Completed on 2026-08-27. See the final milestone documentation at
[`docs/completed/11-media-and-profile-images.md`](../completed/11-media-and-profile-images.md).

## Goal

Allow staff to upload, arrange, select a cover for, and remove images belonging
to packages, accommodation types, and equipment types. Customer-facing package
responses should expose useful package and accommodation images without copying
the same file into multiple records.

## Why this milestone exists

The application database is appropriate for image metadata, but not for image
bytes. Images must be stored in an object/media service that can deliver them
through a CDN and produce optimized sizes for the two frontends.

For the first implementation, use Cloudinary behind a small provider-neutral
media service. This keeps the implementation simple while preventing Cloudinary
logic from spreading across feature modules. The provider can later be replaced
with Cloudflare R2 and Cloudflare Images without redesigning the domain models
or public API.

## Approved scope

- Cloudinary configuration and startup validation
- A shared `media` module responsible for upload and deletion
- Image galleries for `Package`, `AccommodationType`, and `EquipmentType`
- One optional cover image per gallery
- Deterministic image ordering
- Staff upload, reorder, cover-selection, and deletion routes
- Images included in existing staff and public read responses
- Package responses that reference accommodation-type images through package
  requirements rather than copying those images
- File type, content, size, quantity, and authorization validation
- Audit records for image mutations
- Prisma migration, Zod DTOs, Swagger examples, unit tests, and end-to-end tests
- Environment and frontend integration documentation

## Explicitly deferred

- Images for individual accommodation units
- Images for individual equipment assets
- Images for amenities and equipment categories
- Videos and arbitrary document uploads
- Image editing or cropping interfaces in the backend
- Customer uploads and reservation attachments
- Direct browser-to-provider uploads
- Background orphan-reconciliation jobs
- Automatic package inheritance from equipment inclusions

Individual units and assets initially inherit the images displayed for their
type. They should receive their own image models only if the business later
needs to show meaningful physical differences between individual items.

## Storage architecture

```text
Staff frontend
    | multipart image upload + access token
    v
NestJS feature controller
    | authorization and ownership checks
    v
MediaService
    | validated image stream
    v
Cloudinary CDN/media storage
    | asset metadata
    v
PostgreSQL image record
```

The backend handles uploads in this milestone. This is easier to secure and
understand at the current traffic level. Signed direct uploads can replace this
flow later without changing the image response schema.

Never store image bytes, base64 strings, or Cloudinary secrets in PostgreSQL.
Never rely on the Render service filesystem because deployed instances are
ephemeral.

## Configuration

Add these server-only environment variables:

```text
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
```

Requirements:

- Validate all three values during application startup.
- Document them in `.env.example` and `docs/deployment.md` without real values.
- Never return `CLOUDINARY_API_SECRET` or expose it to either frontend.
- Use a project-specific Cloudinary folder such as
  `munimuni/<environment>/<resource-type>/<resource-id>`.
- Add an environment name to the folder so development and production assets
  cannot overwrite one another.

## Domain model

Use three explicit models instead of one polymorphic image table. This preserves
real foreign keys and makes ownership and cascade behavior clear in Prisma.

### Shared fields

Each image model contains:

| Field                     | Purpose                                                 |
| ------------------------- | ------------------------------------------------------- |
| `id`                      | UUID used by this API                                   |
| owner foreign key         | Package, accommodation type, or equipment type owner    |
| `providerAssetId`         | Provider's immutable asset identifier                   |
| `publicId`                | Provider key used for delivery and deletion             |
| `secureUrl`               | HTTPS URL for the original delivered asset              |
| `format`                  | Normalized stored format, such as `jpg` or `webp`       |
| `mimeType`                | Validated media type                                    |
| `width` / `height`        | Pixel dimensions returned by the provider               |
| `sizeBytes`               | Uploaded size used for validation and observability     |
| `altText`                 | Optional accessible description, maximum 200 characters |
| `position`                | Zero-based display order within the owner gallery       |
| `isCover`                 | Whether this is the owner's selected cover              |
| `createdAt` / `updatedAt` | Record timestamps                                       |

Create these models:

- `PackageImage` related to `Package`
- `AccommodationTypeImage` related to `AccommodationType`
- `EquipmentTypeImage` related to `EquipmentType`

Required constraints and indexes:

- Cascade image metadata when its owner is deleted.
- `providerAssetId` must be unique.
- `(ownerId, position)` must be unique.
- A PostgreSQL partial unique index must enforce no more than one
  `isCover = true` image per owner.
- Index the owner foreign key for ordered gallery reads.

The service must compact positions to `0..n-1` after deletion and validate that
a reorder request contains every current image exactly once.

## Image ownership and inheritance

### Packages

Packages have their own promotional gallery. Basic Day Tour and any package
without accommodation requirements depend entirely on this gallery.

### Accommodation types

Accommodation types have a gallery representing that type. Physical
accommodation units use their type's gallery; files are not copied to each unit.

### Equipment types

Equipment types have a profile gallery. Individually tracked assets use their
type's images; files are not copied to each asset.

### Package display fallback

The backend returns both sources and the frontend selects the presentation:

1. Use the package cover image when present.
2. Otherwise use the first cover image from the package's ordered accommodation
   requirements.
3. Otherwise show the frontend's local placeholder.

Package accommodation requirement responses should include their
`accommodationType.images`. Do not copy accommodation image rows or URLs into
`PackageImage`.

Equipment images are not inherited by packages in this milestone because
package inclusions are currently free text and have no reliable equipment-type
relationship.

## API response contract

Use one common image shape in staff and public responses:

```json
{
  "id": "uuid",
  "url": "https://res.cloudinary.com/...",
  "width": 1600,
  "height": 1200,
  "format": "jpg",
  "altText": "Deluxe room facing the pool",
  "position": 0,
  "isCover": true
}
```

Do not expose `providerAssetId`, `publicId`, provider credentials, or internal
folder names in ordinary API responses.

Existing resource responses gain an ordered `images` array. Package requirement
responses also gain the accommodation type's ordered `images` array. Returning
an empty array is preferred over `null` when no images exist.

The URL may be the original secure delivery URL in the API. Frontends should use
documented Cloudinary transformations or named presets for thumbnails and cards
rather than storing transformed variants in the database.

## Staff routes

### Package images

| Method   | Route                                  | Permission        | Purpose                       |
| -------- | -------------------------------------- | ----------------- | ----------------------------- |
| `POST`   | `/api/v1/packages/:id/images`          | `packages:update` | Upload one image              |
| `PUT`    | `/api/v1/packages/:id/images/order`    | `packages:update` | Replace gallery order         |
| `PATCH`  | `/api/v1/packages/:id/images/:imageId` | `packages:update` | Edit alt text or select cover |
| `DELETE` | `/api/v1/packages/:id/images/:imageId` | `packages:update` | Remove one image              |

### Accommodation-type images

Use the same operations under:

```text
/api/v1/accommodation-types/:id/images
```

Require `accommodations:update`.

### Equipment-type images

Use the same operations under:

```text
/api/v1/equipment-types/:id/images
```

Require `equipment:update`.

Upload requests use `multipart/form-data` with:

- `file`: required image file
- `altText`: optional text field
- `isCover`: optional boolean; defaults to `true` only when uploading the first
  image, otherwise `false`

Reorder requests use a Zod-validated JSON body:

```json
{
  "imageIds": ["first-image-uuid", "second-image-uuid"]
}
```

Patch requests use a Zod-validated JSON body with at least one of:

```json
{
  "altText": "Deluxe room facing the pool",
  "isCover": true
}
```

Setting `isCover` to `true` must unset the previous cover in the same database
transaction. `isCover: false` is allowed and may leave the gallery without a
cover. Deleting the cover should promote the first remaining image to cover so
the normal UI remains predictable.

## Upload and validation rules

- Accept JPEG, PNG, and WebP initially.
- Maximum source file size: 5 MB.
- Validate decoded file content or magic bytes, not only the extension or
  request-provided MIME type.
- Reject malformed, empty, unsupported, or oversized files with HTTP 400.
- Generate the provider public ID on the server; never trust a client-supplied
  storage key.
- Strip or prevent risky metadata where supported by the provider.
- Packages: maximum 10 images.
- Accommodation types: maximum 10 images.
- Equipment types: maximum 5 images.
- Check the gallery limit before uploading and enforce it again when saving.
- Upload one file per request to keep failure handling and client progress
  simple.
- Apply the existing global authentication and request-throttling protections.

Image dimensions should not be made artificially strict in the first version.
Document a recommended landscape source ratio for staff and let Cloudinary
produce cropped delivery variants.

## Delivery presets

Document these initial frontend delivery targets:

| Use       | Target box         | Behavior                                        |
| --------- | ------------------ | ----------------------------------------------- |
| Thumbnail | `320x240`          | Fill/crop, automatic quality and format         |
| Card      | `640x480`          | Fill/crop, automatic quality and format         |
| Detail    | maximum `1280x960` | Fit within bounds, automatic quality and format |

Frontends should lazy-load non-cover gallery images and provide width and height
attributes to reduce layout shifting. Cloudinary should deliver WebP or AVIF
when supported by the browser.

## Consistency and failure handling

Cloudinary and PostgreSQL cannot participate in one transaction, so explicitly
handle partial failure:

### Upload

1. Validate authentication, ownership, gallery limit, and file.
2. Upload to Cloudinary.
3. Save the returned metadata in a database transaction.
4. If the database write fails, make a best-effort Cloudinary deletion and log
   the cleanup failure without exposing credentials.

### Delete

1. Validate image ownership using both owner ID and image ID.
2. Ask Cloudinary to delete the asset.
3. Delete its database row and normalize order/cover in a transaction.
4. If the database operation fails after provider deletion, log the inconsistent
   record clearly for manual repair.

Do not introduce queues or a scheduled cleanup subsystem in this milestone.
Those are justified only if production monitoring shows repeated partial
failures.

## Audit events

Record successful mutations without logging image bytes or secrets:

- `package.image_uploaded`, `package.image_updated`,
  `package.images_reordered`, `package.image_deleted`
- Equivalent `accommodation_type.*` and `equipment_type.*` events

Audit details may contain the owner ID, image ID, changed metadata, and position,
but not the raw multipart body, signed credentials, or provider secret.

## Error behavior

Use the existing standard error response shape and Swagger decorators:

- `400 Bad Request`: invalid file/body, unsupported type, size limit, invalid
  reorder list, or gallery maximum reached
- `401 Unauthorized`: missing or invalid access token
- `403 Forbidden`: missing update permission
- `404 Not Found`: owner or owned image does not exist
- `409 Conflict`: concurrent position/cover conflict that cannot be retried
- `502 Bad Gateway`: Cloudinary is unavailable or rejects an otherwise valid
  provider operation

Never reveal provider response bodies or credentials in client errors.

## Suggested module structure

```text
src/media/
  media.module.ts
  media.service.ts
  media.types.ts
  cloudinary.provider.ts
  image-file.validator.ts

src/packages/
  dto/
    package-images.dto.ts
  package-images.controller.ts
  package-images.service.ts

src/accommodations/
  dto/
    accommodation-type-images.dto.ts
  accommodation-type-images.controller.ts
  accommodation-type-images.service.ts

src/equipment/
  dto/
    equipment-type-images.dto.ts
  equipment-type-images.controller.ts
  equipment-type-images.service.ts
```

The shared media service understands external storage only. Feature image
services own database relationships, permissions, ordering, cover rules, and
audit events. Avoid a generic polymorphic image controller or a hierarchy of
base services.

## Incremental implementation and commit boundaries

### Part 1: Storage foundation

- Install the Cloudinary SDK and only the small upload dependencies required by
  NestJS.
- Add environment validation and `.env.example` entries.
- Add the `media` module, provider wrapper, shared result/error types, and file
  validation.
- Unit-test provider mapping and validation without calling the real service.

Suggested commit:

```text
feat(media): add cloud image storage foundation
```

### Part 2: Package image gallery

- Add `PackageImage`, relation, constraints, and migration.
- Implement package upload, update, reorder, and delete routes.
- Include ordered images in staff and public package responses.
- Add audit events, Swagger examples, unit tests, and e2e tests.

Suggested commit:

```text
feat(packages): add image gallery management
```

### Part 3: Accommodation-type image gallery

- Add `AccommodationTypeImage`, relation, constraints, and migration.
- Implement accommodation-type image routes.
- Include ordered images in accommodation responses and package requirement
  responses.
- Test package fallback data for packages with accommodation requirements.

Suggested commit:

```text
feat(accommodations): add type image galleries
```

### Part 4: Equipment-type image gallery

- Add `EquipmentTypeImage`, relation, constraints, and migration.
- Implement equipment-type image routes.
- Include ordered images in equipment-type and inherited asset responses.
- Add audit, Swagger, unit, and e2e coverage.

Suggested commit:

```text
feat(equipment): add type image galleries
```

### Part 5: Integration and deployment hardening

- Update Swagger success and error examples.
- Update `docs/frontend-integration-guide.md`, `docs/routes.md`, and deployment
  documentation.
- Add mocked-provider e2e coverage for upload and cleanup failure paths.
- Run Prisma validation/generation, migration checks, unit/e2e tests, lint,
  format check, build, Swagger generation, and deployment verification.
- Create `docs/11-media-and-profile-images.md` as the completed milestone record.

Suggested commit:

```text
docs(media): complete image integration guidance
```

Stop after every part so it can be reviewed and committed independently before
the next part begins.

## Testing strategy

Do not send test assets to a real Cloudinary account in ordinary CI.

- Unit tests mock the provider wrapper and verify file/metadata mapping.
- Feature service tests verify ownership, limits, cover changes, order
  normalization, cleanup attempts, and audit calls.
- E2E tests replace `MediaService` with an in-memory fake and test multipart
  routes, authentication, permissions, response schemas, and database behavior.
- Keep one tiny valid image fixture and malformed/oversized fixtures under
  `test/fixtures`.
- Manual staging smoke testing may use a dedicated non-production Cloudinary
  folder after automated tests pass.

## Definition of done

- Staff can manage ordered galleries on all three approved resource types.
- Public package responses include package and related accommodation images.
- Basic Day Tour remains displayable without an accommodation requirement.
- Individual units/assets inherit type images without duplicated records.
- Upload constraints and permissions are enforced and documented.
- Image mutations are audited without sensitive data.
- No provider secret or internal identifier is exposed by the API.
- Automated tests do not depend on network access or a real provider account.
- Prisma migration, tests, lint, formatting, build, Swagger, and deployment
  verification all pass.
- The frontend and deployment guides describe the implemented contract.

## Team implementation checklist

- [ ] Part 1 reviewed and committed
- [ ] Part 2 reviewed and committed
- [ ] Part 3 reviewed and committed
- [ ] Part 4 reviewed and committed
- [ ] Part 5 reviewed and committed
- [ ] Production Cloudinary account uses separate credentials/folder from local
- [ ] Production secret is configured only in Render environment variables
- [ ] Frontends use optimized delivery sizes and a local placeholder
- [ ] Usage alerts or monthly usage review are configured in Cloudinary

## Decision log

### 2026-08-25

- Cloudinary is the initial provider because it combines storage,
  transformations, and CDN delivery with the smallest implementation burden.
- Provider-specific behavior remains isolated behind `MediaService` so a future
  Cloudflare R2 migration does not affect feature APIs.
- Packages, accommodation types, and equipment types receive separate image
  tables with real foreign keys.
- Packages expose their own images and related accommodation-type images without
  copying inherited files.
- Individual accommodation units and equipment assets initially inherit their
  type images.
- Uploads pass through the backend initially; direct signed uploads are deferred.
- Existing feature update permissions authorize image management.
