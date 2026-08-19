import { Controller, Get, HttpStatus, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AccessTokenPayload } from '../auth/auth.types';
import {
  CurrentUser,
  RequirePermissions,
} from '../auth/decorators/auth.decorators';
import {
  ApiProtectedErrors,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import { AUDIT_LOG_LIST_EXAMPLE } from '../common/http/swagger-success.examples';
import { AuditService } from './audit.service';
import {
  AuditLogListResponseDto,
  ListAuditLogsQueryDto,
} from './dto/audit.dto';

@ApiTags('Audit Logs')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('audit-logs')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions('audit:read')
  @ApiValidationError()
  @ApiSuccessExample(AuditLogListResponseDto, AUDIT_LOG_LIST_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: AuditLogListResponseDto })
  findAll(
    @CurrentUser() actor: AccessTokenPayload,
    @Query() query: ListAuditLogsQueryDto,
  ): Promise<AuditLogListResponseDto> {
    return this.audit.findAll(actor, query);
  }
}
