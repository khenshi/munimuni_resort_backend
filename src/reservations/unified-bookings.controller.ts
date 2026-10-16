import { Controller, Get, HttpStatus, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { RequirePermissions } from '../auth/decorators/auth.decorators';
import {
  ApiProtectedErrors,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { UnifiedBookingsService } from './unified-bookings.service';
import {
  ListUnifiedBookingsQueryDto,
  UnifiedBookingListResponseDto,
} from './dto/unified-bookings.dto';

@ApiTags('Bookings')
@ApiBearerAuth()
@ApiProtectedErrors()
@Controller('bookings')
export class UnifiedBookingsController {
  constructor(private readonly bookings: UnifiedBookingsService) {}

  @Get()
  @RequirePermissions('reservations:read')
  @ApiOperation({
    summary: 'List reservations and unapproved payment requests together',
    description:
      'Returns one deterministic paginated view. Pending customer payment requests include their held units and never expose private proof URLs.',
  })
  @ApiValidationError()
  @ZodResponse({
    status: HttpStatus.OK,
    type: UnifiedBookingListResponseDto,
  })
  findAll(
    @Query() query: ListUnifiedBookingsQueryDto,
  ): Promise<UnifiedBookingListResponseDto> {
    return this.bookings.findAll(query);
  }
}
