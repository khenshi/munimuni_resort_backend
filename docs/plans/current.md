# Current Plan: Optional Accommodation Unit Auto-Provisioning

**Status:** Active. Frontend contract integration is complete through Milestone
17; Milestone 18 adds optional physical-unit generation when staff create an
accommodation type.

**Last updated:** 2026-09-21

## Goal

Allow authorized staff to create an accommodation type and optionally provision
its initial physical units in one atomic request. The backend generates stable
unit codes and names so the frontend does not need to coordinate multiple unit
creation requests.

## Current state

- `POST /api/v1/accommodation-types` creates only an inactive accommodation
  type and its amenity relationships.
- Physical units are created separately through
  `POST /api/v1/accommodation-units`, with caller-supplied codes and names.
- Accommodation type activation requires at least one active physical unit.
- Unit codes are globally unique and normalized to uppercase.
- Frontend contract integration through Milestone 17 is complete.

## Milestone 18 contract

Extend `POST /api/v1/accommodation-types` with an optional provisioning object:

```json
{
  "name": "Deluxe Room",
  "maxGuests": 4,
  "status": "ACTIVE",
  "amenityIds": [],
  "unitGeneration": {
    "count": 5,
    "codePrefix": "DLX"
  }
}
```

- Omitting `unitGeneration` preserves the existing type-only creation flow.
- `count` must be an integer from 1 through 100.
- `codePrefix` is required when generation is enabled, normalized to uppercase,
  and validated so every generated code fits the existing 50-character limit.
- Codes use the format `PREFIX-01`, `PREFIX-02`, and so on. Numbering starts at
  one and uses at least two digits.
- Names use the format `<Accommodation Type Name> 1`,
  `<Accommodation Type Name> 2`, and so on. The request is rejected if a
  generated name would exceed the existing 100-character limit.
- Generated units start as `ACTIVE`.
- An accommodation type may be created as `ACTIVE` only when the same request
  generates at least one active unit. Creating an active type without unit
  generation remains invalid.
- Type, amenity relationships, generated units, and audit records are created in
  one database transaction. Any validation, uniqueness, or audit failure rolls
  back the complete operation.
- Database uniqueness remains the final authority for unit-code conflicts. A
  generated-code conflict returns `409` without leaving a partial type or unit
  set.

## Response and compatibility

- The create-type response retains all existing accommodation type fields and
  adds `generatedUnits`.
- `generatedUnits` contains each generated unit's `id`, `code`, `name`, and
  `status`, ordered by generated sequence.
- Type-only creation returns `generatedUnits: []`.
- Accommodation type list, detail, and public responses do not expose physical
  units and remain unchanged.
- The separate accommodation-unit create and update routes remain available for
  later manual inventory changes.
- Renaming an accommodation type does not rename existing units or regenerate
  their codes.
- No Prisma schema migration is required because provisioning is request-time
  behavior over the existing type and unit models.

## Frontend handoff

- The staff form provides an **Automatically create physical units** option.
- When enabled, it requires the number of units and shows an editable code-prefix
  suggestion derived from the accommodation type name.
- The form previews the generated code and name pattern before submission.
- The frontend submits one create-type request and displays `generatedUnits` for
  confirmation; it does not generate or create each unit independently.
- Validation and `409` conflicts are shown without assuming that any part of the
  type or unit set was saved.

## Audit behavior

- Preserve `ACCOMMODATION_TYPE_CREATED` for the new type.
- Record `ACCOMMODATION_UNIT_CREATED` for every generated physical unit within
  the same transaction.
- Audit snapshots contain the same provider-safe type and unit fields used by
  existing manual creation flows.

## Verification

- Verify type-only creation remains compatible and returns
  `generatedUnits: []`.
- Verify valid counts generate correctly ordered, uppercase codes and names and
  return accurate `unitCount` and `activeUnitCount` values.
- Verify active type creation succeeds with generated units and remains rejected
  without them.
- Verify count bounds, prefix normalization and format, final code length,
  generated-name length, duplicate codes, permissions, and inactive amenities.
- Verify any generated-unit or audit failure rolls back the type, amenities, and
  all units.
- Verify generated unit audit events and response ordering.
- Verify accommodation lists, details, public catalog responses, reservations,
  and availability behavior remain unchanged except for the newly provisioned
  inventory.
- Synchronize Zod DTOs, Swagger schemas and examples, service tests, route E2E
  tests, and the frontend integration guide.
- Run `npm run lint`, `npm test`, `npm run build`, and `npm run test:e2e`.

## Explicitly deferred

- Automatic generation when adding units to an existing accommodation type.
- Renumbering or renaming existing units after a type or prefix changes.
- Deleting generated units or reusing retired unit codes.
- Per-unit pricing, maintenance scheduling, and cleaning workflows.
- Production deployment or production data changes.

## Completion rule

The milestone is complete when optional atomic provisioning is implemented,
manual creation remains compatible, generated codes and names are concurrency
safe, audit and API contracts are synchronized, relevant verification passes,
and the frontend integration guide documents the final contract.
