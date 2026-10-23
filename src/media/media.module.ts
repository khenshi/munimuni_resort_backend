import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Environment } from '../config/environment.schema';
import {
  CloudinaryProvider,
  createCloudinaryClient,
} from './cloudinary.provider';
import { ImageFileValidator } from './image-file.validator';
import { MediaService } from './media.service';
import { MEDIA_PROVIDER } from './media.types';
import { LocalMediaProvider } from './local-media.provider';
import { LocalMediaController } from './local-media.controller';

@Module({
  controllers: [LocalMediaController],
  providers: [
    {
      provide: MEDIA_PROVIDER,
      inject: [ConfigService, ImageFileValidator],
      useFactory: (
        config: ConfigService<Environment, true>,
        validator: ImageFileValidator,
      ) =>
        config.get('MEDIA_PROVIDER', { infer: true }) === 'local'
          ? new LocalMediaProvider(config, validator)
          : new CloudinaryProvider(createCloudinaryClient(config)),
    },
    ImageFileValidator,
    MediaService,
  ],
  exports: [MediaService, ImageFileValidator],
})
export class MediaModule {}
