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
  EQUIPMENT_TYPE_IMAGE_EXAMPLE,
  EQUIPMENT_TYPE_IMAGE_LIST_EXAMPLE,
} from '../common/http/swagger-success.examples';
import { ImageUploadErrorInterceptor } from '../media/image-upload-error.interceptor';
import { MediaImageResponseDto } from '../media/media.dto';
import { MAX_IMAGE_SIZE_BYTES } from '../media/media.types';
import { EquipmentResourceIdParamsDto } from './dto/equipment.dto';
import {
  EquipmentTypeImageListResponseDto,
  EquipmentTypeImageParamsDto,
  ReorderEquipmentTypeImagesDto,
  UpdateEquipmentTypeImageDto,
  UploadEquipmentTypeImageDto,
} from './dto/equipment-type-images.dto';
import { EquipmentTypeImagesService } from './equipment-type-images.service';

@ApiTags('Rental Equipment Type Images')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('equipment-types/:id/images')
export class EquipmentTypeImagesController {
  constructor(private readonly images: EquipmentTypeImagesService) {}

  @Post()
  @RequirePermissions('equipment:update')
  @UseInterceptors(
    ImageUploadErrorInterceptor,
    FileInterceptor('file', {
      limits: { fileSize: MAX_IMAGE_SIZE_BYTES, files: 1, fields: 2 },
    }),
  )
  @ApiOperation({ summary: 'Upload one rental equipment type image' })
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
  @ApiNotFoundError('Equipment type not found')
  @ApiConflictError('Equipment type image gallery changed; retry the upload')
  @ApiBadGatewayError('Media storage upload failed')
  @ApiSuccessExample(
    MediaImageResponseDto,
    EQUIPMENT_TYPE_IMAGE_EXAMPLE,
    HttpStatus.CREATED,
  )
  @ZodResponse({ status: HttpStatus.CREATED, type: MediaImageResponseDto })
  upload(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: EquipmentResourceIdParamsDto,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() dto: UploadEquipmentTypeImageDto,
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
  @RequirePermissions('equipment:update')
  @ApiOperation({ summary: 'Replace the rental equipment type image order' })
  @ApiValidationError()
  @ApiNotFoundError('Equipment type not found')
  @ApiConflictError('Equipment type image gallery changed; retry the request')
  @ApiSuccessExample(
    EquipmentTypeImageListResponseDto,
    EQUIPMENT_TYPE_IMAGE_LIST_EXAMPLE,
  )
  @ZodResponse({
    status: HttpStatus.OK,
    type: EquipmentTypeImageListResponseDto,
  })
  reorder(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: EquipmentResourceIdParamsDto,
    @Body() dto: ReorderEquipmentTypeImagesDto,
    @Req() request: Request,
  ): Promise<EquipmentTypeImageListResponseDto> {
    return this.images.reorder(actor, params.id, dto, this.context(request));
  }

  @Patch(':imageId')
  @RequirePermissions('equipment:update')
  @ApiOperation({
    summary: 'Update rental equipment type image alt text or cover selection',
  })
  @ApiValidationError()
  @ApiNotFoundError('Equipment type image not found')
  @ApiConflictError('Equipment type image gallery changed; retry the request')
  @ApiSuccessExample(MediaImageResponseDto, EQUIPMENT_TYPE_IMAGE_EXAMPLE)
  @ZodResponse({ status: HttpStatus.OK, type: MediaImageResponseDto })
  update(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: EquipmentTypeImageParamsDto,
    @Body() dto: UpdateEquipmentTypeImageDto,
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
  @RequirePermissions('equipment:update')
  @ApiOperation({ summary: 'Delete one rental equipment type image' })
  @ApiNotFoundError('Equipment type image not found')
  @ApiConflictError('Equipment type image gallery changed; retry the request')
  @ApiBadGatewayError('Media storage deletion failed')
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: 'Image deleted' })
  delete(
    @CurrentUser() actor: AccessTokenPayload,
    @Param() params: EquipmentTypeImageParamsDto,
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
