import { ConflictException, NotFoundException } from '@nestjs/common';
import type { AuditService } from '../audit/audit.service';
import type { MediaService } from '../media/media.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { AccessTokenPayload } from '../auth/auth.types';
import { PaymentAccountsService } from './payment-accounts.service';
import {
  CreatePaymentAccountDto,
  UpdatePaymentAccountDto,
} from './dto/payment-accounts.dto';

const id = '6f4341e9-66bf-4e6a-b49f-579c2d4d0368';
const actor = { sub: 'reviewer' } as AccessTokenPayload;
const details = {
  institution: 'Example Bank',
  method: 'BANK_TRANSFER' as const,
  accountName: 'Example Resort',
  accountNumber: '0001234567',
};
const image = {
  providerAssetId: 'provider-secret',
  publicId: 'old-public-id',
  secureUrl: 'https://example.com/qr.png',
  format: 'png',
  mimeType: 'image/png',
  width: 256,
  height: 256,
  sizeBytes: 1200,
};
const original = {
  id,
  ...details,
  instructions: null,
  isActive: true,
  position: 0,
  qr: image,
  createdAt: new Date('2026-10-09T00:00:00Z'),
  updatedAt: new Date('2026-10-09T00:00:00Z'),
};

describe('PaymentAccountsService', () => {
  const database = {
    resortPaymentAccount: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    resortPaymentAccountQr: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
      delete: jest.fn(),
    },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const media = { uploadImage: jest.fn(), deleteImage: jest.fn() };
  const audit = { record: jest.fn() };
  const logger = { error: jest.fn() };
  const service = new PaymentAccountsService(
    database as unknown as PrismaService,
    media as unknown as MediaService,
    audit as unknown as AuditService,
    logger as never,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    database.$transaction.mockImplementation(
      (work: (tx: typeof database) => unknown) => work(database),
    );
    database.resortPaymentAccount.findUnique.mockResolvedValue(original);
    database.resortPaymentAccount.update.mockResolvedValue(original);
    database.resortPaymentAccount.create.mockResolvedValue(original);
    database.resortPaymentAccountQr.findUnique.mockResolvedValue(image);
    media.uploadImage.mockResolvedValue({
      ...image,
      publicId: 'new-public-id',
    });
  });

  it('publishes only active accounts without provider identifiers or staff metadata', async () => {
    database.resortPaymentAccount.findMany.mockImplementation(
      ({ where }: { where: { isActive?: boolean } }) =>
        Promise.resolve(
          where.isActive
            ? [original]
            : [original, { ...original, isActive: false }],
        ),
    );
    const publicList = await service.list(true);
    expect(publicList.data).toHaveLength(1);
    expect(database.resortPaymentAccount.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { isActive: true } }),
    );
    expect(publicList.data[0]).toMatchObject({
      ...details,
      qr: { url: image.secureUrl },
    });
    const output = JSON.stringify(publicList);
    expect(output).not.toContain('provider-secret');
    expect(output).not.toContain('old-public-id');
    expect(output).not.toContain('isActive');
    const staffList = await service.list();
    expect(staffList.data).toHaveLength(2);
    expect(staffList.data[1].isActive).toBe(false);
  });

  it('returns an empty list when no account is available', async () => {
    database.resortPaymentAccount.findMany.mockResolvedValue([]);
    await expect(service.list(true)).resolves.toEqual({ data: [] });
  });

  it('resolves a classification under a row lock and copies immutable financial details', async () => {
    const mutable = { ...original };
    database.resortPaymentAccount.findUnique.mockResolvedValue(mutable);
    const classification = await service.resolveForApproval(
      database as never,
      id,
    );
    expect(database.$queryRaw).toHaveBeenCalled();
    expect(classification).toEqual({
      method: 'BANK_TRANSFER',
      receivingAccountId: id,
      receivingAccountSnapshot: details,
    });
    mutable.accountNumber = 'UPDATED';
    expect(classification.receivingAccountSnapshot.accountNumber).toBe(
      '0001234567',
    );
  });

  it('rejects an inactive account even if the frontend still offers it', async () => {
    database.resortPaymentAccount.findUnique.mockResolvedValue({
      ...original,
      isActive: false,
    });
    await expect(
      service.resolveForApproval(database as never, id),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects nonexistent accounts without verifying with an external provider', async () => {
    database.resortPaymentAccount.findUnique.mockResolvedValue(null);
    await expect(
      service.resolveForApproval(database as never, id),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(media.uploadImage).not.toHaveBeenCalled();
  });

  it('requires an active matching account only for bank and wallet payments', async () => {
    await expect(
      service.resolveForPayment(database as never, 'BANK_TRANSFER'),
    ).rejects.toBeInstanceOf(ConflictException);
    database.resortPaymentAccount.findUnique.mockResolvedValueOnce({
      ...original,
      isActive: false,
    });
    await expect(
      service.resolveForPayment(database as never, 'BANK_TRANSFER', id),
    ).rejects.toThrow('inactive');
    await expect(
      service.resolveForPayment(database as never, 'E_WALLET', id),
    ).rejects.toThrow('does not match');
    await expect(
      service.resolveForPayment(database as never, 'CASH'),
    ).resolves.toEqual({
      receivingAccountId: null,
      receivingAccountSnapshot: null,
    });
    await expect(
      service.resolveForPayment(database as never, 'CARD', id),
    ).rejects.toThrow('only supported');
  });

  it('audits creation and deactivation without copying account numbers', async () => {
    await service.create(
      actor,
      CreatePaymentAccountDto.schema.parse(details),
      {},
    );
    database.resortPaymentAccount.update.mockResolvedValue({
      ...original,
      isActive: false,
    });
    await service.update(actor, id, { isActive: false }, {});
    expect(database.resortPaymentAccount.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { isActive: false } }),
    );
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain(
      details.accountNumber,
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'payment_account.updated',
        details: { fields: ['isActive'], isActive: false },
      }),
      database,
    );
  });

  it('does not activate an inactive account or reset order on an unrelated PATCH', () => {
    expect(
      UpdatePaymentAccountDto.schema.parse({ instructions: 'Scan the QR' }),
    ).toEqual({ instructions: 'Scan the QR' });
    expect(UpdatePaymentAccountDto.schema.safeParse({}).success).toBe(false);
    expect(
      CreatePaymentAccountDto.schema.safeParse({ ...details, method: 'CASH' })
        .success,
    ).toBe(false);
  });

  it('replaces a QR and cleans up the old asset only after persistence succeeds', async () => {
    await service.uploadQr(actor, id, {} as Express.Multer.File, {});
    expect(database.resortPaymentAccountQr.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          accountId: id,
          publicId: 'new-public-id',
        }) as unknown,
      }),
    );
    expect(media.deleteImage).toHaveBeenCalledWith('old-public-id');
    expect(media.deleteImage).not.toHaveBeenCalledWith('new-public-id');
  });

  it('keeps the old QR and cleans up the new upload after transaction failure', async () => {
    audit.record.mockRejectedValueOnce(new Error('audit failed'));
    await expect(
      service.uploadQr(actor, id, {} as Express.Multer.File, {}),
    ).rejects.toThrow('audit failed');
    expect(media.deleteImage).toHaveBeenCalledWith('new-public-id');
    expect(media.deleteImage).not.toHaveBeenCalledWith('old-public-id');
  });

  it('returns the committed result when old QR cleanup fails', async () => {
    media.deleteImage.mockRejectedValue(new Error('provider unavailable'));
    await expect(
      service.uploadQr(actor, id, {} as Express.Multer.File, {}),
    ).resolves.toMatchObject({ id });
    expect(logger.error).toHaveBeenCalled();
  });

  it('removes the QR while retaining its account', async () => {
    database.resortPaymentAccount.update.mockResolvedValue({
      ...original,
      qr: null,
    });
    await expect(service.removeQr(actor, id, {})).resolves.toMatchObject({
      id,
      qr: null,
    });
    expect(database.resortPaymentAccountQr.delete).toHaveBeenCalledWith({
      where: { accountId: id },
    });
    expect(media.deleteImage).toHaveBeenCalledWith('old-public-id');
  });
});
