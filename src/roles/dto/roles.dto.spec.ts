import { RoleListResponseDto } from './roles.dto';

describe('Role DTOs', () => {
  it('accepts the seeded Finance role in role responses', () => {
    const response = {
      key: 'FINANCE',
      name: 'Finance',
      description: 'Revenue reporting only',
      permissions: ['revenue:read'],
    };

    expect(RoleListResponseDto.schema.parse([response])).toEqual([response]);
  });
});
