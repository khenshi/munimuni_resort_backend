import { ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import type { AuditAction, AuditTargetType } from './audit.constants';
import type {
  AuditLogListResponseDto,
  ListAuditLogsQueryDto,
} from './dto/audit.dto';
import { resolveAuditDisplay } from './audit-display';

const auditLogSelect = {
  id: true,
  action: true,
  targetType: true,
  targetId: true,
  details: true,
  ipAddress: true,
  userAgent: true,
  createdAt: true,
  actor: {
    select: { id: true, email: true, firstName: true, lastName: true },
  },
} satisfies Prisma.AuditLogSelect;

type AuditDatabase = Pick<Prisma.TransactionClient, 'auditLog'>;

export interface RecordAuditInput {
  actorUserId?: string;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId?: string;
  details?: Prisma.InputJsonObject;
  context?: SessionContext;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(
    input: RecordAuditInput,
    database: AuditDatabase = this.prisma,
  ): Promise<void> {
    await database.auditLog.create({
      data: {
        actorUserId: input.actorUserId,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId,
        details: input.details,
        ipAddress: input.context?.ipAddress,
        userAgent: input.context?.userAgent,
      },
    });
  }

  async findAll(
    actor: AccessTokenPayload,
    query: ListAuditLogsQueryDto,
  ): Promise<AuditLogListResponseDto> {
    if (actor.role !== 'SUPERADMIN') {
      throw new ForbiddenException('Only superadmins can view audit logs');
    }

    const where: Prisma.AuditLogWhereInput = {
      actorUserId: query.actorId,
      action: query.action,
      targetType: query.targetType,
      targetId: query.targetId,
      createdAt:
        query.from || query.to
          ? {
              gte: query.from ? new Date(query.from) : undefined,
              lte: query.to ? new Date(query.to) : undefined,
            }
          : undefined,
    };
    const skip = (query.page - 1) * query.limit;
    const [logs, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        select: auditLogSelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: query.limit,
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    const display = await resolveAuditDisplay(
      this.prisma,
      logs.map((log) => ({
        action: log.action as AuditAction,
        targetType: log.targetType as AuditTargetType,
        targetId: log.targetId,
        details: log.details,
      })),
    );

    return {
      data: logs.map((log, index) => ({
        ...log,
        action: log.action as AuditAction,
        targetType: log.targetType as AuditTargetType,
        targetLabel: display[index]?.targetLabel ?? null,
        details: this.toDetails(log.details),
        detailLabels: display[index]?.detailLabels ?? {},
        createdAt: log.createdAt.toISOString(),
      })),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  private toDetails(value: Prisma.JsonValue): Record<string, unknown> | null {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value
      : null;
  }
}
