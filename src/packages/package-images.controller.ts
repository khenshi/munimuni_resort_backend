import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import {
  CurrentUser,
  RequirePermissions,
} from '../auth/decorators/auth.decorators';
import {
  ApiBadGatewayError,
  ApiConflictError,
  ApiNotFoundError,
  ApiProtectedErrors,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import {
  PACKAGE_IMAGE_EXAMPLE,
  PACKAGE_IMAGE_LIST_EXAMPLE,
} from '../common/http/swagger-success.examples';
import { ImageUploadErrorInterceptor } from '../media/image-upload-error.interceptor';
import { MediaImageResponseDto } from '../media/media.dto';
import { MAX_IMAGE_SIZE_BYTES } from '../media/media.types';
import {
  PackageImageListResponseDto,
  PackageImageParamsDto,
  ReorderPackageImagesDto,
  UpdatePackageImageDto,
  UploadPackageImageDto,
} from './dto/package-images.dto';
import { PackageIdParamsDto } from './dto/packages.dto';
import { PackageImagesService } from './package-images.service';

@ApiTags('Package Images')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('packages/:id/images')
export class PackageImagesController {
  constructor(private readonly images: PackageImagesService) {}

  @Post()
  @RequirePermissions('packages:update')
  @UseInterceptors(
    ImageUploadErrorInterceptor,
    FileInterceptor('file', {
      limits: { fileSize: MAX_IMAGE_SIZE_BYTES, files: 1, fields: 2 },
    }),
  )
  @ApiOperation({ summary: 'Upload one package image' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        altText: { type: 'string', maxLength: 200, nullable: true },
        isCover: { type: 'boolean' },
      },
    },
  })
  @ApiValidationError()
  @ApiNotFoundError('Package not found')
  @ApiConflictError('Package image gallery changed; retry the upload')
  @ApiBadGatewayError('Media storage upload failed')
  @ApiSuccessExample(
    MediaImageResponseDto,
    PACKAGE_IMAGE_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({ status: HttpStatus.CREATED, type: MediaImageResponseDto })
  upload(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: PackageIdParamsDto,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() dto: UploadPackageImageDto,
    @Req() request: Request,
  ): Promise<MediaImageResponseDto> {
    return this.images.upload(
      actor,
      params.id,
      file,
      dto,
      this.context(request),
    );
  }

  @Put('order')
  @RequirePermissions('packages:update')
  @ApiOperation({ summary: 'Replace the package image display order' })
  @ApiValidationError()
  @ApiNotFoundError('Package not found')
  @ApiConflictError('Package image gallery changed; retry the request')
  @ApiSuccessExample(PackageImageListResponseDto, PACKAGE_IMAGE_LIST_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: PackageImageListResponseDto })
  reorder(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: PackageIdParamsDto,
    @Body() dto: ReorderPackageImagesDto,
    @Req() request: Request,
  ): Promise<PackageImageListResponseDto> {
    return this.images.reorder(actor, params.id, dto, this.context(request));
  }

  @Patch(':imageId')
  @RequirePermissions('packages:update')
  @ApiOperation({ summary: 'Update package image alt text or cover selection' })
  @ApiValidationError()
  @ApiNotFoundError('Package image not found')
  @ApiConflictError('Package image gallery changed; retry the request')
  @ApiSuccessExample(MediaImageResponseDto, PACKAGE_IMAGE_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: MediaImageResponseDto })
  update(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: PackageImageParamsDto,
    @Body() dto: UpdatePackageImageDto,
    @Req() request: Request,
  ): Promise<MediaImageResponseDto> {
    return this.images.update(
      actor,
      params.id,
      params.imageId,
      dto,
      this.context(request),
    );
  }

  @Delete(':imageId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('packages:update')
  @ApiOperation({ summary: 'Delete one package image' })
  @ApiNotFoundError('Package image not found')
  @ApiConflictError('Package image gallery changed; retry the request')
  @ApiBadGatewayError('Media storage deletion failed')
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: 'Image deleted' })
  delete(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: PackageImageParamsDto,
    @Req() request: Request,
  ): Promise<void> {
    return this.images.delete(
      actor,
      params.id,
      params.imageId,
      this.context(request),
    );
  }

  private context(request: Request): SessionContext {
    const userAgent = request.headers['user-agent'];
    return {
      ipAddress: request.ip,
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
    };
  }
}
