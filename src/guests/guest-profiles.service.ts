import { Injectable } from '@nestjs/common';
import type { SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';

type GuestProfileDatabase = Pick<
  Prisma.TransactionClient,
  'guestProfile' | 'auditLog'
>;

interface BookingContactProfileInput {
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string;
}

@Injectable()
export class GuestProfilesService {
  constructor(private readonly audit: AuditService) {}

  async findOrCreateForBooking(
    database: GuestProfileDatabase,
    input: BookingContactProfileInput,
    context: SessionContext,
  ): Promise<{ id: string }> {
    if (input.email === null) {
      const profile = await database.guestProfile.create({
        data: input,
        select: { id: true },
      });
      await this.audit.record(
        {
          action: 'guest.profile_created',
          targetType: 'GUEST_PROFILE',
          targetId: profile.id,
          context,
        },
        database,
      );
      return profile;
    }
    const created = await database.guestProfile.createMany({
      data: {
        firstName: input.firstName,
        lastName: input.lastName,
        email: input.email,
        phone: input.phone,
      },
      skipDuplicates: true,
    });
    const profile = await database.guestProfile.findUnique({
      where: { email_phone: { email: input.email, phone: input.phone } },
      select: { id: true },
    });

    if (!profile) {
      throw new Error('Guest profile could not be resolved after creation');
    }

    if (created.count === 1) {
      await this.audit.record(
        {
          action: 'guest.profile_created',
          targetType: 'GUEST_PROFILE',
          targetId: profile.id,
          context,
        },
        database,
      );
    }

    return profile;
  }
}
