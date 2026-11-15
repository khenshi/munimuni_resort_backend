import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { BookingDateBlocksController } from './booking-date-blocks.controller';
import { BookingDateBlocksService } from './booking-date-blocks.service';

@Module({
  imports: [AuditModule],
  controllers: [BookingDateBlocksController],
  providers: [BookingDateBlocksService],
  exports: [BookingDateBlocksService],
})
export class BookingDateBlocksModule {}
