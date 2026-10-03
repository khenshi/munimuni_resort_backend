import { AuditService } from '../audit/audit.service';
import { GuestProfilesService } from './guest-profiles.service';

describe('GuestProfilesService', () => {
  const database = {
    guestProfile: {
      create: jest.fn(),
      createMany: jest.fn(),
      findUnique: jest.fn(),
    },
    auditLog: { create: jest.fn() },
  };
  const audit = { record: jest.fn() };
  const service = new GuestProfilesService(audit as unknown as AuditService);
  const input = {
    firstName: 'Maria',
    lastName: 'Santos',
    email: 'maria@example.com',
    phone: '+639171234567',
  };

  beforeEach(() => jest.clearAllMocks());

  it('creates and audits a new booking contact profile', async () => {
    database.guestProfile.createMany.mockResolvedValue({ count: 1 });
    database.guestProfile.findUnique.mockResolvedValue({ id: 'profile-id' });

    await expect(
      service.findOrCreateForBooking(database, input, {
        ipAddress: '127.0.0.1',
      }),
    ).resolves.toEqual({ id: 'profile-id' });
    expect(database.guestProfile.createMany).toHaveBeenCalledWith({
      data: input,
      skipDuplicates: true,
    });
    expect(audit.record).toHaveBeenCalledWith(
      {
        action: 'guest.profile_created',
        targetType: 'GUEST_PROFILE',
        targetId: 'profile-id',
        context: { ipAddress: '127.0.0.1' },
      },
      database,
    );
  });

  it('reuses a matching profile without overwriting or auditing it', async () => {
    database.guestProfile.createMany.mockResolvedValue({ count: 0 });
    database.guestProfile.findUnique.mockResolvedValue({ id: 'profile-id' });

    await expect(
      service.findOrCreateForBooking(database, input, {}),
    ).resolves.toEqual({ id: 'profile-id' });
    expect(audit.record).not.toHaveBeenCalled();
  });
  it('creates distinct no-email profiles without matching solely by phone', async () => {
    database.guestProfile.create
      .mockResolvedValueOnce({ id: 'first' })
      .mockResolvedValueOnce({ id: 'second' });
    await expect(
      service.findOrCreateForBooking(database, { ...input, email: null }, {}),
    ).resolves.toEqual({ id: 'first' });
    await expect(
      service.findOrCreateForBooking(database, { ...input, email: null }, {}),
    ).resolves.toEqual({ id: 'second' });
    expect(database.guestProfile.findUnique).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledTimes(2);
  });
});
