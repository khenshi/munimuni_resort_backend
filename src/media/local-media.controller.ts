import {
  Controller,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  Query,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiQuery,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Public } from '../auth/decorators/auth.decorators';
import { LocalMediaProvider } from './local-media.provider';
import { MEDIA_PROVIDER } from './media.types';
import type { MediaProvider } from './media.types';

@ApiTags('Local media')
@Controller('media/local')
@Public()
export class LocalMediaController {
  constructor(
    @Inject(MEDIA_PROVIDER) private readonly provider: MediaProvider,
  ) {}

  @Get('public/:file')
  @Header('Cross-Origin-Resource-Policy', 'cross-origin')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Read a public image from local media storage' })
  @ApiProduces('image/jpeg', 'image/png', 'image/webp')
  @ApiOkResponse({
    description: 'Image bytes',
    schema: { type: 'string', format: 'binary' },
  })
  @ApiNotFoundResponse({
    description: 'Local media is disabled or the image does not exist',
  })
  @ApiServiceUnavailableResponse({
    description: 'Local media storage is unavailable',
  })
  publicImage(@Param('file') file: string): Promise<StreamableFile> {
    return this.localProvider().openImage(file, 'upload');
  }

  @Get('private/:file')
  @Header('Cross-Origin-Resource-Policy', 'cross-origin')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @ApiOperation({
    summary:
      'Redeem a short-lived local private image URL issued by an authorized proof-access route',
  })
  @ApiQuery({ name: 'expires', type: String, required: true })
  @ApiQuery({ name: 'signature', type: String, required: true })
  @ApiProduces('image/jpeg', 'image/png', 'image/webp')
  @ApiOkResponse({
    description: 'Private image bytes',
    schema: { type: 'string', format: 'binary' },
  })
  @ApiForbiddenResponse({ description: 'The signed URL is invalid or expired' })
  @ApiNotFoundResponse({
    description: 'Local media is disabled or the image does not exist',
  })
  @ApiServiceUnavailableResponse({
    description: 'Local media storage is unavailable',
  })
  privateImage(
    @Param('file') file: string,
    @Query('expires') expires: unknown,
    @Query('signature') signature: unknown,
  ): Promise<StreamableFile> {
    const provider = this.localProvider();
    provider.verifyPrivateAccess(file, expires, signature);
    return provider.openImage(file, 'authenticated');
  }

  private localProvider(): LocalMediaProvider {
    if (!(this.provider instanceof LocalMediaProvider))
      throw new NotFoundException('Local media is disabled');
    return this.provider;
  }
}
