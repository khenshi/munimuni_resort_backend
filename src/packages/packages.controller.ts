import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import {
  CurrentUser,
  RequirePermissions,
} from '../auth/decorators/auth.decorators';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import {
  ApiConflictError,
  ApiNotFoundError,
  ApiProtectedErrors,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import {
  PACKAGE_EXAMPLE,
  PACKAGE_LIST_EXAMPLE,
} from '../common/http/swagger-success.examples';
import {
  CreatePackageDto,
  ListPackagesQueryDto,
  PackageIdParamsDto,
  PackageListResponseDto,
  PackageResponseDto,
  UpdatePackageDto,
} from './dto/packages.dto';
import { PackagesService } from './packages.service';

@ApiTags('Packages')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('packages')
export class PackagesController {
  constructor(private readonly packages: PackagesService) {}

  @Post()
  @RequirePermissions('packages:create')
  @ApiOperation({ summary: 'Create a resort package' })
  @ApiValidationError()
  @ApiConflictError('Package name or slug is already in use')
  @ApiSuccessExample(PackageResponseDto, PACKAGE_EXAMPLE, HttpStatus.CREATED)
  @ZodResponse({ status: HttpStatus.CREATED, type: PackageResponseDto })
  create(
    @CurrentUser() actor: AccessTokenPayload,
    @Body() dto: CreatePackageDto,
    @Req() request: Request,
  ): Promise<PackageResponseDto> {
    return this.packages.create(actor, dto, this.context(request));
  }

  @Get()
  @RequirePermissions('packages:read')
  @ApiOperation({ summary: 'List resort packages for staff' })
  @ApiValidationError()
  @ApiSuccessExample(PackageListResponseDto, PACKAGE_LIST_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: PackageListResponseDto })
  findAll(
    @Query() query: ListPackagesQueryDto,
  ): Promise<PackageListResponseDto> {
    return this.packages.findAll(query);
  }

  @Get(':id')
  @RequirePermissions('packages:read')
  @ApiOperation({ summary: 'View a resort package' })
  @ApiValidationError()
  @ApiNotFoundError('Package not found')
  @ApiSuccessExample(PackageResponseDto, PACKAGE_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: PackageResponseDto })
  findOne(@Param() params: PackageIdParamsDto): Promise<PackageResponseDto> {
    return this.packages.findOne(params.id);
  }

  @Patch(':id')
  @RequirePermissions('packages:update')
  @ApiOperation({ summary: 'Update package details and composition' })
  @ApiValidationError()
  @ApiNotFoundError('Package not found')
  @ApiConflictError('Package name or slug is already in use')
  @ApiSuccessExample(PackageResponseDto, PACKAGE_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: PackageResponseDto })
  update(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: PackageIdParamsDto,
    @Body() dto: UpdatePackageDto,
    @Req() request: Request,
  ): Promise<PackageResponseDto> {
    return this.packages.update(actor, params.id, dto, this.context(request));
  }

  private context(request: Request): SessionContext {
    const userAgent = request.headers['user-agent'];
    return {
      ipAddress: request.ip,
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
    };
  }
}
