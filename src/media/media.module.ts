import { Module } from '@nestjs/common';
import {
  CloudinaryProvider,
  cloudinaryClientProvider,
} from './cloudinary.provider';
import { ImageFileValidator } from './image-file.validator';
import { MediaService } from './media.service';
import { MEDIA_PROVIDER } from './media.types';

@Module({
  providers: [
    cloudinaryClientProvider,
    CloudinaryProvider,
    { provide: MEDIA_PROVIDER, useExisting: CloudinaryProvider },
    ImageFileValidator,
    MediaService,
  ],
  exports: [MediaService, ImageFileValidator],
})
export class MediaModule {}
