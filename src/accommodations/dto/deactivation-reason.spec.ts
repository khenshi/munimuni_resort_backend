import { UpdatePackageDto } from '../../packages/dto/packages.dto';
import {
  UpdateAccommodationTypeDto,
  UpdateAccommodationUnitDto,
} from './accommodations.dto';
import { ConfirmUnitDeactivationDto } from './unit-deactivation.dto';

describe('Deactivation reasons', () => {
  const cases = [
    ['package', UpdatePackageDto.schema, { status: 'INACTIVE' }],
    [
      'accommodation type',
      UpdateAccommodationTypeDto.schema,
      { status: 'INACTIVE' },
    ],
    [
      'physical unit',
      UpdateAccommodationUnitDto.schema,
      { status: 'INACTIVE' },
    ],
    [
      'reviewed unit',
      ConfirmUnitDeactivationDto.schema,
      { previewToken: 'a'.repeat(64), replacements: [] },
    ],
  ] as const;

  it.each(cases)('%s requires a nonblank reason', (_name, schema, input) => {
    for (const reason of [undefined, '', '   ', 'x'.repeat(1001)]) {
      expect(schema.safeParse({ ...input, reason }).success).toBe(false);
    }
    expect(
      schema.parse({ ...input, reason: '  Scheduled repairs  ' }),
    ).toMatchObject({
      reason: 'Scheduled repairs',
    });
  });

  it('preserves activation and ordinary edits without a reason', () => {
    for (const schema of [
      UpdatePackageDto.schema,
      UpdateAccommodationTypeDto.schema,
      UpdateAccommodationUnitDto.schema,
    ]) {
      expect(schema.safeParse({ status: 'ACTIVE' }).success).toBe(true);
      expect(schema.safeParse({ name: 'New name' }).success).toBe(true);
    }
  });
});
