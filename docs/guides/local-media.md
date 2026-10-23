# Local media storage

Set `MEDIA_PROVIDER=local` to keep new catalog images and payment evidence on
the API device. The default is `cloudinary` when the setting is absent; existing
online deployments retain their provider and HTTPS URLs. There is no provider
fallback, cloud import, or migration of existing media. Database metadata uses
the existing fields; the local deployment applies a compatibility migration for
gallery URL constraints.

Configure these server-only values:

```dotenv
MEDIA_PROVIDER=local
LOCAL_MEDIA_DIRECTORY=/var/lib/munimuni/media
LOCAL_MEDIA_PUBLIC_ORIGIN=http://localhost:3001
LOCAL_MEDIA_SIGNING_SECRET=replace-with-a-distinct-random-secret-at-least-32-characters
```

Use an absolute directory dedicated to application-managed media, outside the
application image, with enough persistent storage. The API creates `public` and
`private` subdirectories and probes their write/delete access during startup.
It rejects symbolic-link storage directories and fails startup if the configured
storage is unavailable. Do not expose this directory through another static-file
server. `.local-media/` is ignored by Git for developer installations; never
commit uploaded files or signing keys. Docker volume wiring is a later milestone.

`LOCAL_MEDIA_PUBLIC_ORIGIN` is the browser-accessible API origin, without a path
or trailing slash. It must use HTTPS, or HTTP on `localhost`, `127.0.0.1`, or
`[::1]`. The configured `API_PREFIX` is appended automatically. Do not use the
container's internal hostname as the browser origin. Cloudinary credentials are
required only when the Cloudinary provider is selected. Local signing keys must
contain at least 32 characters and differ from authentication, recovery, and
booking-management secrets. Keep the same key across ordinary restarts; rotating
it invalidates outstanding proof links without changing the stored files.
The catalog image tables accept HTTPS provider URLs and these loopback HTTP URLs
so package, accommodation, equipment, and payment-account QR uploads work with
the local provider.
Frontend response validators and image/content security configuration must allow
these loopback HTTP URLs in the local deployment; frontend packaging and rendered
verification remain a later milestone.

Existing multipart upload, validation, ownership, database-transaction cleanup,
and delete workflows are retained. Uploaded content remains limited to validated
JPEG, PNG, or WebP, at most 5 MB. Files use generated UUID names, are published
atomically without overwriting existing files, and are kept outside the public
routes until publication. Local preparation removes standard EXIF, XMP, text,
thumbnail, comment, and color-profile metadata while retaining image data and
necessary standardized JPEG color markers. It does not recompress images or
apply EXIF orientation. Representative rotated photos, CMYK images, and animated
images still require visual verification before deployment.

The HTTP delivery routes are:

| Route | Access |
| --- | --- |
| `GET /api/v1/media/local/public/:file` | Public catalog images |
| `GET /api/v1/media/local/private/:file?expires=...&signature=...` | A valid, unexpired proof capability issued by an existing authorized proof-access route |

Replace `/api/v1` if `API_PREFIX` differs. Cloudinary mode returns `404` on these
routes. Filenames, formats, and storage namespaces are checked; arbitrary paths,
symbolic-link files, and public access to private files are rejected. Missing
files return `404`; unavailable storage fails without treating the files as
successfully deleted. Image responses use their validated MIME type, `nosniff`,
`no-store`, and a cross-origin resource policy permitting the locally hosted
frontends on other ports. Private responses also prohibit referrer propagation.

Proof links retain the existing five-minute access model. Authentication and
permissions are checked by the existing booking/payment/refund evidence routes
before a link is issued. The signed URL then acts as a bearer capability; it
does not require an Authorization header when displayed in an image element.
Changing the file, format, expiry, or signature invalidates the link. Request a
fresh link after expiry. Do not persist signed URLs in frontend storage or add
them to analytics/logs. API request logs redact signed query values and private
media referrer URLs, including mixed-case route variants.

Ordinary restarts reuse the files and database records. Backups must include both
PostgreSQL and this directory using the coordinated procedure from the remaining
offline deployment plan. Do not delete volumes or run test-reset scripts to
update an installation with retained operational data.

Automated filesystem and HTTP tests establish local storage, restart/reopen,
private/public isolation, authorization before proof-link issuance, expiry,
tampering, traversal, symlink rejection, metadata removal, and failure handling.
They do not establish browser rendering, Docker volume persistence, backup
restoration, platform coverage, or complete disconnected operation.
