import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import { HRIS_EXAMPLES } from './hris.examples';
import { UseGuards } from '@nestjs/common';
import { HrisAccessGuard } from './hris-access.guard';
import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import {
  CurrentUser,
  RequirePermissions,
} from '../auth/decorators/auth.decorators';
import type { AccessTokenPayload } from '../auth/auth.types';
import {
  ApiProtectedErrors,
  ApiValidationError,
  ApiConflictError,
  ApiNotFoundError,
} from '../common/http/swagger-error.decorators';
import { HrisService } from './hris.service';
import * as D from './dto/hris.dto';

@ApiTags('Hris')
@ApiBearerAuth()
@UseGuards(HrisAccessGuard)
@ApiProtectedErrors()
@ApiValidationError()
@ApiConflictError('Conflicting operation or stale revision')
@ApiNotFoundError('Record not found or outside your access boundary')
@Controller('hris')
export class HrisController {
  constructor(private readonly hris: HrisService) {}
  @Get('departments')
  @ApiSuccessExample(
    D.DepartmentListDto,
    HRIS_EXAMPLES['DepartmentListDto'],
    200,
  )
  @ZodResponse({ status: 200, type: D.DepartmentListDto })
  departmentsList(@CurrentUser() actor: AccessTokenPayload) {
    return this.hris.catalogList(actor, 'departments');
  }
  @Post('departments')
  @RequirePermissions('staff:manage')
  @ApiSuccessExample(
    D.DepartmentResponseDto,
    HRIS_EXAMPLES['DepartmentResponseDto'],
    201,
  )
  @ZodResponse({ status: 201, type: D.DepartmentResponseDto })
  departmentsCreate(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: D.DepartmentDto,
  ) {
    return this.hris.catalogSave(actor, 'departments', dto);
  }
  @Patch('departments/:id')
  @RequirePermissions('staff:manage')
  @ApiSuccessExample(
    D.DepartmentResponseDto,
    HRIS_EXAMPLES['DepartmentResponseDto'],
    200,
  )
  @ZodResponse({ status: 200, type: D.DepartmentResponseDto })
  departmentsUpdate(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: D.IdDto,
    @Body() dto: D.DepartmentDto,
  ) {
    return this.hris.catalogSave(actor, 'departments', dto, params.id);
  }
  @Get('job-titles')
  @ApiSuccessExample(D.CatalogListDto, HRIS_EXAMPLES['CatalogListDto'], 200)
  @ZodResponse({ status: 200, type: D.CatalogListDto })
  jobtitlesList(@CurrentUser() actor: AccessTokenPayload) {
    return this.hris.catalogList(actor, 'job-titles');
  }
  @Post('job-titles')
  @RequirePermissions('staff:manage')
  @ApiSuccessExample(
    D.CatalogResponseDto,
    HRIS_EXAMPLES['CatalogResponseDto'],
    201,
  )
  @ZodResponse({ status: 201, type: D.CatalogResponseDto })
  jobtitlesCreate(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: D.CatalogDto,
  ) {
    return this.hris.catalogSave(actor, 'job-titles', dto);
  }
  @Patch('job-titles/:id')
  @RequirePermissions('staff:manage')
  @ApiSuccessExample(
    D.CatalogResponseDto,
    HRIS_EXAMPLES['CatalogResponseDto'],
    200,
  )
  @ZodResponse({ status: 200, type: D.CatalogResponseDto })
  jobtitlesUpdate(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: D.IdDto,
    @Body() dto: D.CatalogDto,
  ) {
    return this.hris.catalogSave(actor, 'job-titles', dto, params.id);
  }
  @Get('leave-types')
  @ApiSuccessExample(D.CatalogListDto, HRIS_EXAMPLES['CatalogListDto'], 200)
  @ZodResponse({ status: 200, type: D.CatalogListDto })
  leavetypesList(@CurrentUser() actor: AccessTokenPayload) {
    return this.hris.catalogList(actor, 'leave-types');
  }
  @Post('leave-types')
  @RequirePermissions('staff:manage')
  @ApiSuccessExample(
    D.CatalogResponseDto,
    HRIS_EXAMPLES['CatalogResponseDto'],
    201,
  )
  @ZodResponse({ status: 201, type: D.CatalogResponseDto })
  leavetypesCreate(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: D.CatalogDto,
  ) {
    return this.hris.catalogSave(actor, 'leave-types', dto);
  }
  @Patch('leave-types/:id')
  @RequirePermissions('staff:manage')
  @ApiSuccessExample(
    D.CatalogResponseDto,
    HRIS_EXAMPLES['CatalogResponseDto'],
    200,
  )
  @ZodResponse({ status: 200, type: D.CatalogResponseDto })
  leavetypesUpdate(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: D.IdDto,
    @Body() dto: D.CatalogDto,
  ) {
    return this.hris.catalogSave(actor, 'leave-types', dto, params.id);
  }
  @Get('departments/:id/managers')
  @RequirePermissions('staff:manage')
  @ApiSuccessExample(D.ManagerListDto, HRIS_EXAMPLES['ManagerListDto'], 200)
  @ZodResponse({ status: 200, type: D.ManagerListDto })
  managers(@CurrentUser() actor: AccessTokenPayload, @Param() params: D.IdDto) {
    return this.hris.managers(actor, params.id);
  }
  @Patch('departments/:id/managers')
  @RequirePermissions('staff:manage')
  @ApiSuccessExample(D.ManagerListDto, HRIS_EXAMPLES['ManagerListDto'], 200)
  @ZodResponse({ status: 200, type: D.ManagerListDto })
  manager(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: D.IdDto,
    @Body() dto: D.ManagerDto,
  ) {
    return this.hris.manager(actor, params.id, dto);
  }
  @Get('shift-templates')
  @RequirePermissions('hris:read')
  @ApiSuccessExample(D.TemplateListDto, HRIS_EXAMPLES['TemplateListDto'], 200)
  @ZodResponse({ status: 200, type: D.TemplateListDto })
  templates(@CurrentUser() actor: AccessTokenPayload) {
    return this.hris.templates(actor);
  }
  @Post('shift-templates')
  @RequirePermissions('staff:manage')
  @ApiSuccessExample(
    D.TemplateResponseDto,
    HRIS_EXAMPLES['TemplateResponseDto'],
    201,
  )
  @ZodResponse({ status: 201, type: D.TemplateResponseDto })
  templateCreate(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: D.TemplateDto,
  ) {
    return this.hris.template(actor, dto);
  }
  @Patch('shift-templates/:id')
  @RequirePermissions('staff:manage')
  @ApiSuccessExample(
    D.TemplateResponseDto,
    HRIS_EXAMPLES['TemplateResponseDto'],
    200,
  )
  @ZodResponse({ status: 200, type: D.TemplateResponseDto })
  templateUpdate(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: D.IdDto,
    @Body() dto: D.TemplateDto,
  ) {
    return this.hris.template(actor, dto, params.id);
  }
  @Get('rosters')
  @RequirePermissions('hris:read')
  @ApiSuccessExample(D.RosterListDto, HRIS_EXAMPLES['RosterListDto'], 200)
  @ZodResponse({ status: 200, type: D.RosterListDto })
  rosterList(
    @CurrentUser() actor: AccessTokenPayload,
    @Query() query: D.RangeQueryDto,
  ) {
    return this.hris.rosterList(actor, query);
  }
  @Post('rosters')
  @RequirePermissions('hris:schedule')
  @ApiSuccessExample(
    D.RosterResponseDto,
    HRIS_EXAMPLES['RosterResponseDto'],
    201,
  )
  @ZodResponse({ status: 201, type: D.RosterResponseDto })
  rosterSave(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: D.RosterDto,
  ) {
    return this.hris.saveRoster(actor, dto);
  }
  @Get('rosters/:id')
  @RequirePermissions('hris:read')
  @ApiSuccessExample(
    D.RosterResponseDto,
    HRIS_EXAMPLES['RosterResponseDto'],
    200,
  )
  @ZodResponse({ status: 200, type: D.RosterResponseDto })
  rosterGet(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: D.IdDto,
  ) {
    return this.hris.roster(actor, params.id);
  }
  @Get('rosters/:id/history')
  @RequirePermissions('hris:read')
  @ApiSuccessExample(D.HistoryDto, HRIS_EXAMPLES['HistoryDto'], 200)
  @ZodResponse({ status: 200, type: D.HistoryDto })
  rosterHistory(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: D.IdDto,
  ) {
    return this.hris.rosterHistory(actor, params.id);
  }
  @Post('rosters/:id/publish')
  @RequirePermissions('hris:schedule')
  @ApiSuccessExample(
    D.RosterResponseDto,
    HRIS_EXAMPLES['RosterResponseDto'],
    201,
  )
  @ZodResponse({ status: 201, type: D.RosterResponseDto })
  publish(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: D.IdDto,
    @Body() dto: D.PublishDto,
  ) {
    return this.hris.publish(actor, params.id, dto);
  }
  @Get('duties')
  @RequirePermissions('hris:read')
  @ApiSuccessExample(D.DutyListDto, HRIS_EXAMPLES['DutyListDto'], 200)
  @ZodResponse({ status: 200, type: D.DutyListDto })
  duties(
    @CurrentUser() actor: AccessTokenPayload,
    @Query() query: D.RangeQueryDto,
  ) {
    return this.hris.duties(actor, query);
  }
  @Post('duties/:id/attendance')
  @RequirePermissions('hris:attendance')
  @ApiSuccessExample(
    D.AttendanceResponseDto,
    HRIS_EXAMPLES['AttendanceResponseDto'],
    201,
  )
  @ZodResponse({ status: 201, type: D.AttendanceResponseDto })
  record(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: D.IdDto,
    @Body() dto: D.AttendanceDto,
  ) {
    return this.hris.recordAttendance(actor, params.id, dto);
  }
  @Get('attendance/:id/history')
  @RequirePermissions('hris:read')
  @ApiSuccessExample(D.HistoryDto, HRIS_EXAMPLES['HistoryDto'], 200)
  @ZodResponse({ status: 200, type: D.HistoryDto })
  attendanceHistory(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: D.IdDto,
  ) {
    return this.hris.attendanceHistory(actor, params.id);
  }
  @Post('attendance/:id/corrections')
  @RequirePermissions('hris:attendance')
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
    return this.hris.requestCorrection(actor, params.id, dto);
  }
  @Get('corrections')
  @RequirePermissions('hris:read')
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
    return this.hris.corrections(actor, query);
  }
  @Post('corrections/:id/review')
  @RequirePermissions('hris:approve')
  @ApiSuccessExample(
    D.CorrectionResponseDto,
    HRIS_EXAMPLES['CorrectionResponseDto'],
    201,
  )
  @ZodResponse({ status: 201, type: D.CorrectionResponseDto })
  correctionReview(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: D.IdDto,
    @Body() dto: D.ReviewDto,
  ) {
    return this.hris.reviewCorrection(actor, params.id, dto);
  }
  @Post('leaves')
  @RequirePermissions('hris:leave')
  @ApiSuccessExample(D.LeaveResponseDto, HRIS_EXAMPLES['LeaveResponseDto'], 201)
  @ZodResponse({ status: 201, type: D.LeaveResponseDto })
  leave(@CurrentUser() actor: AccessTokenPayload, @Body() dto: D.LeaveDto) {
    return this.hris.requestLeave(actor, dto);
  }
  @Get('leaves')
  @RequirePermissions('hris:read')
  @ApiSuccessExample(D.LeaveListDto, HRIS_EXAMPLES['LeaveListDto'], 200)
  @ZodResponse({ status: 200, type: D.LeaveListDto })
  leaves(
    @CurrentUser() actor: AccessTokenPayload,
    @Query() query: D.RangeQueryDto,
  ) {
    return this.hris.leaves(actor, query);
  }
  @Post('leaves/:id/review')
  @RequirePermissions('hris:approve')
  @ApiSuccessExample(D.LeaveResponseDto, HRIS_EXAMPLES['LeaveResponseDto'], 201)
  @ZodResponse({ status: 201, type: D.LeaveResponseDto })
  leaveReview(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: D.IdDto,
    @Body() dto: D.ReviewDto,
  ) {
    return this.hris.reviewLeave(actor, params.id, dto);
  }
  @Post('leaves/:id/cancel')
  @RequirePermissions('hris:approve')
  @ApiSuccessExample(D.LeaveResponseDto, HRIS_EXAMPLES['LeaveResponseDto'], 201)
  @ZodResponse({ status: 201, type: D.LeaveResponseDto })
  leaveCancel(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: D.IdDto,
    @Body() dto: D.ReasonDto,
  ) {
    return this.hris.cancelLeave(actor, params.id, dto);
  }
  @Get('summary')
  @RequirePermissions('hris:read')
  @ApiSuccessExample(D.SummaryDto, HRIS_EXAMPLES['SummaryDto'], 200)
  @ZodResponse({ status: 200, type: D.SummaryDto })
  summary(
    @CurrentUser() actor: AccessTokenPayload,
    @Query() query: D.RangeQueryDto,
  ) {
    return this.hris.summary(actor, query);
  }

  @Get('leaves/:id/history')
  @RequirePermissions('hris:read')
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
    return this.hris.requestHistory(actor, params.id, 'leave', false);
  }

  @Get('corrections/:id/history')
  @RequirePermissions('hris:read')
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
    return this.hris.requestHistory(actor, params.id, 'correction', false);
  }
  @Get('user-options')
  @RequirePermissions('staff:manage')
  @ApiSuccessExample(D.UserOptionsDto, HRIS_EXAMPLES['UserOptionsDto'], 200)
  @ZodResponse({ status: 200, type: D.UserOptionsDto })
  userOptions(
    @CurrentUser() actor: AccessTokenPayload,
    @Query() query: D.UserOptionsQueryDto,
  ) {
    return this.hris.userOptions(actor, query);
  }
}
