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
  ACCOMMODATION_TYPE_IMAGE_EXAMPLE,
  ACCOMMODATION_TYPE_IMAGE_LIST_EXAMPLE,
} from '../common/http/swagger-success.examples';
import { ImageUploadErrorInterceptor } from '../media/image-upload-error.interceptor';
import { MediaImageResponseDto } from '../media/media.dto';
import { MAX_IMAGE_SIZE_BYTES } from '../media/media.types';
import { ResourceIdParamsDto } from './dto/accommodations.dto';
import {
  AccommodationTypeImageListResponseDto,
  AccommodationTypeImageParamsDto,
  ReorderAccommodationTypeImagesDto,
  UpdateAccommodationTypeImageDto,
  UploadAccommodationTypeImageDto,
} from './dto/accommodation-type-images.dto';
import { AccommodationTypeImagesService } from './accommodation-type-images.service';

@ApiTags('Accommodation Type Images')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('accommodation-types/:id/images')
export class AccommodationTypeImagesController {
  constructor(private readonly images: AccommodationTypeImagesService) {}

  @Post()
  @RequirePermissions('accommodations:update')
  @UseInterceptors(
    ImageUploadErrorInterceptor,
    FileInterceptor('file', {
      limits: { fileSize: MAX_IMAGE_SIZE_BYTES, files: 1, fields: 2 },
    }),
  )
  @ApiOperation({ summary: 'Upload one accommodation type image' })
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
  @ApiNotFoundError('Accommodation type not found')
  @ApiConflictError(
    'Accommodation type image gallery changed; retry the upload',
  )
  @ApiBadGatewayError('Media storage upload failed')
  @ApiSuccessExample(
    MediaImageResponseDto,
    ACCOMMODATION_TYPE_IMAGE_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({ status: HttpStatus.CREATED, type: MediaImageResponseDto })
  upload(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: ResourceIdParamsDto,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() dto: UploadAccommodationTypeImageDto,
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
  @RequirePermissions('accommodations:update')
  @ApiOperation({ summary: 'Replace the accommodation type image order' })
  @ApiValidationError()
  @ApiNotFoundError('Accommodation type not found')
  @ApiConflictError(
    'Accommodation type image gallery changed; retry the request',
  )
  @ApiSuccessExample(
    AccommodationTypeImageListResponseDto,
    ACCOMMODATION_TYPE_IMAGE_LIST_EXAMPLE,
  )
  @ZodResponse({
    status: HttpStatus.OK,
    type: AccommodationTypeImageListResponseDto,
  })
  reorder(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: ResourceIdParamsDto,
    @Body() dto: ReorderAccommodationTypeImagesDto,
    @Req() request: Request,
  ): Promise<AccommodationTypeImageListResponseDto> {
    return this.images.reorder(actor, params.id, dto, this.context(request));
  }

  @Patch(':imageId')
  @RequirePermissions('accommodations:update')
  @ApiOperation({
    summary: 'Update accommodation type image alt text or cover selection',
  })
  @ApiValidationError()
  @ApiNotFoundError('Accommodation type image not found')
  @ApiConflictError(
    'Accommodation type image gallery changed; retry the request',
  )
  @ApiSuccessExample(MediaImageResponseDto, ACCOMMODATION_TYPE_IMAGE_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: MediaImageResponseDto })
  update(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: AccommodationTypeImageParamsDto,
    @Body() dto: UpdateAccommodationTypeImageDto,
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
  @RequirePermissions('accommodations:update')
  @ApiOperation({ summary: 'Delete one accommodation type image' })
  @ApiNotFoundError('Accommodation type image not found')
  @ApiConflictError(
    'Accommodation type image gallery changed; retry the request',
  )
  @ApiBadGatewayError('Media storage deletion failed')
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: 'Image deleted' })
  delete(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: AccommodationTypeImageParamsDto,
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
