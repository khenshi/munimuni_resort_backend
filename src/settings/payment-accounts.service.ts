import {
  BadGatewayException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { MediaService } from '../media/media.service';
import {
  MediaProviderError,
  type MediaUploadResult,
} from '../media/media.types';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentMethod } from '../generated/prisma/enums';
import { usesPaymentAccount } from '../common/payment-methods';
import {
  CreatePaymentAccountDto,
  PaymentAccountListResponseDto,
  PublicPaymentAccountListResponseDto,
  UpdatePaymentAccountDto,
  receivingAccountSnapshotSchema,
} from './dto/payment-accounts.dto';

const accountInclude = {
  qr: true,
} satisfies Prisma.ResortPaymentAccountInclude;
type Account = Prisma.ResortPaymentAccountGetPayload<{
  include: typeof accountInclude;
}>;

@Injectable()
export class PaymentAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly audit: AuditService,
    @InjectPinoLogger(PaymentAccountsService.name)
    private readonly logger: PinoLogger,
  ) {}

  list(publicOnly: true): Promise<PublicPaymentAccountListResponseDto>;
  list(publicOnly?: false): Promise<PaymentAccountListResponseDto>;
  async list(publicOnly = false) {
    const records = await this.prisma.resortPaymentAccount.findMany({
      where: publicOnly ? { isActive: true } : {},
      include: accountInclude,
      orderBy: [{ position: 'asc' }, { institution: 'asc' }, { id: 'asc' }],
    });
    return {
      data: records.map((record) =>
        publicOnly ? this.toPublic(record) : this.toResponse(record),
      ),
    };
  }

  async create(
    actor: AccessTokenPayload,
    dto: CreatePaymentAccountDto,
    context: SessionContext,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const record = await tx.resortPaymentAccount.create({
        data: dto,
        include: accountInclude,
      });
      await this.record(
        tx,
        actor,
        record.id,
        'payment_account.created',
        context,
        { isActive: record.isActive, method: record.method },
      );
      return this.toResponse(record);
    });
  }

  async update(
    actor: AccessTokenPayload,
    id: string,
    dto: UpdatePaymentAccountDto,
    context: SessionContext,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const record = await tx.resortPaymentAccount.update({
        where: { id },
        data: dto,
        include: accountInclude,
      });
      await this.record(tx, actor, id, 'payment_account.updated', context, {
        fields: Object.keys(dto),
        isActive: record.isActive,
      });
      return this.toResponse(record);
    });
  }

  async resolveForApproval(tx: Prisma.TransactionClient, id: string) {
    const account = await this.lock(tx, id);
    if (!account.isActive)
      throw new ConflictException(
        'Receiving account is inactive; select an active account',
      );
    const snapshot = receivingAccountSnapshotSchema.parse(account);
    return {
      method: snapshot.method,
      receivingAccountId: account.id,
      receivingAccountSnapshot: snapshot,
    };
  }

  async resolveForPayment(
    tx: Prisma.TransactionClient,
    method: PaymentMethod,
    id?: string | null,
  ) {
    if (!usesPaymentAccount(method)) {
      if (id !== undefined && id !== null)
        throw new ConflictException(
          'Payment accounts are only supported for bank transfers and e-wallets',
        );
      return {
        receivingAccountId: null,
        receivingAccountSnapshot: null,
      };
    }
    if (!id)
      throw new ConflictException(
        'An active payment account is required for bank transfers and e-wallets',
      );
    const account = await this.lock(tx, id);
    if (!account.isActive)
      throw new ConflictException(
        'Receiving account is inactive; select an active account',
      );
    if (account.method !== method)
      throw new ConflictException(
        'Payment account method does not match the payment method',
      );
    const snapshot = receivingAccountSnapshotSchema.parse(account);
    return {
      receivingAccountId: account.id,
      receivingAccountSnapshot: snapshot,
    };
  }

  async uploadQr(
    actor: AccessTokenPayload,
    id: string,
    file: Express.Multer.File | undefined,
    context: SessionContext,
  ) {
    const owner = await this.prisma.resortPaymentAccount.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!owner) throw new NotFoundException('Payment account not found');
    let uploaded: MediaUploadResult;
    try {
      uploaded = await this.media.uploadImage({
        file,
        target: { resourceType: 'payment-account-qrs', resourceId: id },
      });
    } catch (error: unknown) {
      if (error instanceof MediaProviderError)
        throw new BadGatewayException('Payment account QR upload failed');
      throw error;
    }
    let result: {
      oldPublicId: string | undefined;
      response: ReturnType<PaymentAccountsService['toResponse']>;
    };
    try {
      result = await this.prisma.$transaction(async (tx) => {
        await this.lock(tx, id);
        const old = await tx.resortPaymentAccountQr.findUnique({
          where: { accountId: id },
        });
        const data = { ...uploaded };
        await tx.resortPaymentAccountQr.upsert({
          where: { accountId: id },
          create: { accountId: id, ...data },
          update: data,
        });
        const record = await tx.resortPaymentAccount.update({
          where: { id },
          data: { updatedAt: new Date() },
          include: accountInclude,
        });
        await this.record(
          tx,
          actor,
          id,
          'payment_account.qr_updated',
          context,
          {},
        );
        return {
          oldPublicId: old?.publicId,
          response: this.toResponse(record),
        };
      });
    } catch (error: unknown) {
      await this.cleanup(uploaded.publicId, id);
      throw error;
    }
    if (result.oldPublicId) await this.cleanup(result.oldPublicId, id);
    return result.response;
  }

  async removeQr(
    actor: AccessTokenPayload,
    id: string,
    context: SessionContext,
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const old = await tx.resortPaymentAccountQr.findUnique({
        where: { accountId: id },
      });
      if (old) {
        await tx.resortPaymentAccountQr.delete({ where: { accountId: id } });
        await this.record(
          tx,
          actor,
          id,
          'payment_account.qr_removed',
          context,
          {},
        );
      }
      const record = await tx.resortPaymentAccount.update({
        where: { id },
        data: { updatedAt: new Date() },
        include: accountInclude,
      });
      return { oldPublicId: old?.publicId, response: this.toResponse(record) };
    });
    if (result.oldPublicId) await this.cleanup(result.oldPublicId, id);
    return result.response;
  }

  private async lock(tx: Prisma.TransactionClient, id: string) {
    await tx.$queryRaw(
      Prisma.sql`SELECT id FROM resort_payment_accounts WHERE id = ${id}::uuid FOR UPDATE`,
    );
    const record = await tx.resortPaymentAccount.findUnique({ where: { id } });
    if (!record) throw new NotFoundException('Payment account not found');
    return record;
  }

  private toPublic(record: Account) {
    return {
      id: record.id,
      ...receivingAccountSnapshotSchema.parse(record),
      instructions: record.instructions,
      position: record.position,
      qr: record.qr
        ? {
            url: record.qr.secureUrl,
            width: record.qr.width,
            height: record.qr.height,
          }
        : null,
    };
  }

  private toResponse(record: Account) {
    return {
      ...this.toPublic(record),
      isActive: record.isActive,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private record(
    tx: Prisma.TransactionClient,
    actor: AccessTokenPayload,
    id: string,
    action:
      | 'payment_account.created'
      | 'payment_account.updated'
      | 'payment_account.qr_updated'
      | 'payment_account.qr_removed',
    context: SessionContext,
    details: Prisma.InputJsonObject,
  ) {
    return this.audit.record(
      {
        actorUserId: actor.sub,
        action,
        targetType: 'PAYMENT_ACCOUNT',
        targetId: id,
        context,
        details,
      },
      tx,
    );
  }

  private async cleanup(publicId: string, id: string) {
    try {
      await this.media.deleteImage(publicId);
    } catch (error: unknown) {
      this.logger.error(
        { err: error, paymentAccountId: id },
        'Failed to clean up payment account QR image',
      );
    }
  }
}
