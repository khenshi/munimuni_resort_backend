import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import { HRIS_EXAMPLES } from './hris.examples';
import { UseGuards } from '@nestjs/common';
import { HrisAccessGuard } from './hris-access.guard';
import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { CurrentUser } from '../auth/decorators/auth.decorators';
import type { AccessTokenPayload } from '../auth/auth.types';
import {
  ApiProtectedErrors,
  ApiValidationError,
  ApiConflictError,
  ApiNotFoundError,
} from '../common/http/swagger-error.decorators';
import { HrisService } from './hris.service';
import * as D from './dto/hris.dto';

@ApiTags('HrisMe')
@ApiBearerAuth()
@UseGuards(HrisAccessGuard)
@ApiProtectedErrors()
@ApiValidationError()
@ApiConflictError('Conflicting operation or stale revision')
@ApiNotFoundError('Record not found or outside your access boundary')
@Controller('hris/me')
export class HrisMeController {
  constructor(private readonly hris: HrisService) {}
  @Get('profile')
  @ApiSuccessExample(D.StaffResponseDto, HRIS_EXAMPLES['StaffResponseDto'], 200)
  @ZodResponse({ status: 200, type: D.StaffResponseDto })
  profile(@CurrentUser() actor: AccessTokenPayload) {
    return this.hris.me(actor);
  }
  @Get('duties')
  @ApiSuccessExample(D.DutyListDto, HRIS_EXAMPLES['DutyListDto'], 200)
  @ZodResponse({ status: 200, type: D.DutyListDto })
  duties(
    @CurrentUser() actor: AccessTokenPayload,
    @Query() query: D.RangeQueryDto,
  ) {
    return this.hris.duties(actor, query, true);
  }
  @Get('summary')
  @ApiSuccessExample(D.SummaryDto, HRIS_EXAMPLES['SummaryDto'], 200)
  @ZodResponse({ status: 200, type: D.SummaryDto })
  summary(
    @CurrentUser() actor: AccessTokenPayload,
    @Query() query: D.RangeQueryDto,
  ) {
    return this.hris.summary(actor, query, true);
  }
  @Get('attendance/:id/history')
  @ApiSuccessExample(D.HistoryDto, HRIS_EXAMPLES['HistoryDto'], 200)
  @ZodResponse({ status: 200, type: D.HistoryDto })
  attendanceHistory(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: D.IdDto,
  ) {
    return this.hris.attendanceHistory(actor, params.id, true);
  }
  @Post('attendance/:id/corrections')
  @ApiSuccessExample(
    D.CorrectionResponseDto,
    HRIS_EXAMPLES['CorrectionResponseDto'],
    201,
  )
  @ZodResponse({ status: 201, type: D.CorrectionResponseDto })
  correction(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: D.IdDto,
    @Body() dto: D.CorrectionDto,
  ) {
    return this.hris.requestCorrection(actor, params.id, dto, true);
  }
  @Get('corrections')
  @ApiSuccessExample(
    D.CorrectionListDto,
    HRIS_EXAMPLES['CorrectionListDto'],
    200,
  )
  @ZodResponse({ status: 200, type: D.CorrectionListDto })
  corrections(
    @CurrentUser() actor: AccessTokenPayload,
    @Query() query: D.RangeQueryDto,
  ) {
    return this.hris.corrections(actor, query, true);
  }
  @Get('leaves')
  @ApiSuccessExample(D.LeaveListDto, HRIS_EXAMPLES['LeaveListDto'], 200)
  @ZodResponse({ status: 200, type: D.LeaveListDto })
  leaves(
    @CurrentUser() actor: AccessTokenPayload,
    @Query() query: D.RangeQueryDto,
  ) {
    return this.hris.leaves(actor, query, true);
  }
  @Post('leaves')
  @ApiSuccessExample(D.LeaveResponseDto, HRIS_EXAMPLES['LeaveResponseDto'], 201)
  @ZodResponse({ status: 201, type: D.LeaveResponseDto })
  leave(@CurrentUser() actor: AccessTokenPayload, @Body() dto: D.LeaveDto) {
    return this.hris.requestLeave(actor, dto, true);
  }
  @Post('leaves/:id/withdraw')
  @ApiSuccessExample(D.LeaveResponseDto, HRIS_EXAMPLES['LeaveResponseDto'], 201)
  @ZodResponse({ status: 201, type: D.LeaveResponseDto })
  withdraw(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: D.IdDto,
    @Body() dto: D.WithdrawalDto,
  ) {
    return this.hris.cancelLeave(actor, params.id, dto, true);
  }

  @Get('leaves/:id/history')
  @ApiSuccessExample(
    D.RequestHistoryDto,
    HRIS_EXAMPLES['RequestHistoryDto'],
    200,
  )
  @ZodResponse({ status: 200, type: D.RequestHistoryDto })
  leaveHistory(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: D.IdDto,
  ) {
    return this.hris.requestHistory(actor, params.id, 'leave', true);
  }

  @Get('corrections/:id/history')
  @ApiSuccessExample(
    D.RequestHistoryDto,
    HRIS_EXAMPLES['RequestHistoryDto'],
    200,
  )
  @ZodResponse({ status: 200, type: D.RequestHistoryDto })
  correctionHistory(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: D.IdDto,
  ) {
    return this.hris.requestHistory(actor, params.id, 'correction', true);
  }
}
