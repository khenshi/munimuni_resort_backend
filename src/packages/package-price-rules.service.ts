import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { CatalogCacheService } from '../common/cache/catalog-cache.service';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreatePriceRuleDto,
  priceRuleShape,
  PriceRuleResponseDto,
  UpdatePriceRuleDto,
} from './dto/package-price-rules.dto';

const days = [
  'SUNDAY',
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
] as const;
type Rule = Prisma.PackagePriceRuleGetPayload<object>;
export function compatibleUnit(type: string, mode: string) {
  return type === 'OVERNIGHT'
    ? 'PER_NIGHT'
    : mode === 'PER_PERSON'
      ? 'PER_GUEST'
      : 'PER_PACKAGE';
}
@Injectable()
export class PackagePriceRulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly cache: CatalogCacheService,
  ) {}

  async list(id: string) {
    if (
      !(await this.prisma.package.findUnique({
        where: { id },
        select: { id: true },
      }))
    )
      throw new NotFoundException('Package not found');
    const rules = await this.prisma.packagePriceRule.findMany({
      where: { packageId: id },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return { data: rules.map((rule) => this.response(rule)) };
  }
  async create(
    actor: AccessTokenPayload,
    id: string,
    dto: CreatePriceRuleDto,
    context: SessionContext,
  ) {
    return this.mutate(actor, id, undefined, dto, context);
  }
  async update(
    actor: AccessTokenPayload,
    id: string,
    ruleId: string,
    dto: UpdatePriceRuleDto,
    context: SessionContext,
  ) {
    return this.mutate(actor, id, ruleId, dto, context);
  }
  private async mutate(
    actor: AccessTokenPayload,
    id: string,
    ruleId: string | undefined,
    dto: CreatePriceRuleDto | UpdatePriceRuleDto,
    context: SessionContext,
  ) {
    try {
      return await this.cache.afterCommit(['packages'], () =>
        this.prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM packages WHERE id = ${id}::uuid FOR UPDATE`;
          const pkg = await tx.package.findUnique({
            where: { id },
            select: { type: true, pricingMode: true },
          });
          if (!pkg) throw new NotFoundException('Package not found');
          const before = ruleId
            ? await tx.packagePriceRule.findFirst({
                where: { id: ruleId, packageId: id },
              })
            : null;
          if (ruleId && !before)
            throw new NotFoundException('Price rule not found');
          const old = before ? this.response(before) : undefined;
          const input = priceRuleShape.safeParse({ ...old, ...dto });
          if (!input.success)
            throw new BadRequestException(
              input.error.issues.map((issue) => issue.message),
            );
          const value = input.data;
          if (value.unit !== compatibleUnit(pkg.type, pkg.pricingMode))
            throw new BadRequestException(
              'Price unit is incompatible with the package',
            );
          const reason = 'reason' in dto ? dto.reason : undefined;
          if (
            before &&
            before.status !== 'INACTIVE' &&
            value.status === 'INACTIVE' &&
            !reason
          )
            throw new BadRequestException(
              'A reason is required for deactivation',
            );
          const data = {
            name: value.name,
            unit: value.unit,
            amount: value.amount,
            kind: value.kind,
            startDate: value.startDate
              ? new Date(`${value.startDate}T00:00:00.000Z`)
              : null,
            endDate: value.endDate
              ? new Date(`${value.endDate}T00:00:00.000Z`)
              : null,
            dayOfWeek:
              value.dayOfWeek == null ? null : days.indexOf(value.dayOfWeek),
            status: value.status,
          };
          if (
            before &&
            before.name === data.name &&
            before.unit === data.unit &&
            before.amount.equals(data.amount) &&
            before.kind === data.kind &&
            before.startDate?.getTime() === data.startDate?.getTime() &&
            before.endDate?.getTime() === data.endDate?.getTime() &&
            before.dayOfWeek === data.dayOfWeek &&
            before.status === data.status
          )
            return this.response(before);
          if (value.status === 'ACTIVE') {
            const candidates = await tx.packagePriceRule.findMany({
              where: {
                packageId: id,
                status: 'ACTIVE',
                kind: value.kind,
                unit: value.unit,
                ...(ruleId ? { id: { not: ruleId } } : {}),
                ...(value.kind === 'WEEKDAY'
                  ? { dayOfWeek: data.dayOfWeek }
                  : {}),
              },
            });
            if (
              candidates.some(
                (other) =>
                  (!data.endDate ||
                    !other.startDate ||
                    other.startDate < data.endDate) &&
                  (!other.endDate ||
                    !data.startDate ||
                    data.startDate < other.endDate),
              )
            )
              throw new ConflictException('Active price rules overlap');
          }
          const after = before
            ? await tx.packagePriceRule.update({
                where: { id: before.id },
                data,
              })
            : await tx.packagePriceRule.create({
                data: { ...data, packageId: id },
              });
          const result = this.response(after);
          await this.audit.record(
            {
              actorUserId: actor.sub,
              action: !before
                ? 'PACKAGE_PRICE_RULE_CREATED'
                : before.status !== after.status
                  ? after.status === 'ACTIVE'
                    ? 'PACKAGE_PRICE_RULE_REACTIVATED'
                    : 'PACKAGE_PRICE_RULE_DEACTIVATED'
                  : 'PACKAGE_PRICE_RULE_UPDATED',
              targetType: 'PACKAGE',
              targetId: id,
              details: {
                before: old ? { ...old } : null,
                after: { ...result },
                ...(after.status === 'INACTIVE' && before?.status !== 'INACTIVE'
                  ? { reason: reason ?? null }
                  : {}),
              },
              context,
            },
            tx,
          );
          return result;
        }),
      );
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        ['P2004', 'P2034'].includes(String(error.code))
      )
        throw new ConflictException(
          'Active price rules overlap or changed concurrently',
        );
      throw error;
    }
  }
  private response(rule: Rule): PriceRuleResponseDto {
    return {
      id: rule.id,
      packageId: rule.packageId,
      name: rule.name,
      unit: rule.unit,
      amount: rule.amount.toFixed(2),
      kind: rule.kind,
      startDate: rule.startDate?.toISOString().slice(0, 10) ?? null,
      endDate: rule.endDate?.toISOString().slice(0, 10) ?? null,
      dayOfWeek: rule.dayOfWeek === null ? null : days[rule.dayOfWeek],
      status: rule.status,
      createdAt: rule.createdAt.toISOString(),
      updatedAt: rule.updatedAt.toISOString(),
    };
  }
}
