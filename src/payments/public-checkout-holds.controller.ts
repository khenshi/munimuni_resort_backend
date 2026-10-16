import { Body, Controller, Get, HttpStatus, Param, Post } from '@nestjs/common';
import {
  ApiConflictError,
  ApiNotFoundError,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ZodResponse } from 'nestjs-zod';
import { Public } from '../auth/decorators/auth.decorators';
import type { Request } from 'express';
import { Req } from '@nestjs/common';
import { CheckoutHoldsService } from './checkout-holds.service';
import {
  CheckoutHoldReferenceDto,
  CheckoutHoldResponseDto,
  StartCheckoutHoldDto,
} from './dto/checkout-holds.dto';

@ApiTags('Public Checkout Holds')
@Public()
@Throttle({ default: { limit: 20, ttl: 60_000 } })
@Controller('public/checkout-holds')
export class PublicCheckoutHoldsController {
  constructor(private readonly holds: CheckoutHoldsService) {}

  @Post()
  @ApiOperation({ summary: 'Create a timed checkout inventory hold' })
  @ApiValidationError()
  @ApiConflictError('The package or requested units are no longer available')
  @ZodResponse({ status: HttpStatus.CREATED, type: CheckoutHoldResponseDto })
  start(
    @Body() dto: StartCheckoutHoldDto,
    @Req() request: Request,
  ): Promise<CheckoutHoldResponseDto> {
    return this.holds.start(dto, {
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    });
  }

  @Get(':reference')
  @ApiOperation({ summary: 'Read a timed checkout inventory hold' })
  @ApiValidationError()
  @ApiNotFoundError('Checkout hold not found')
  @ZodResponse({ status: HttpStatus.OK, type: CheckoutHoldResponseDto })
  findOne(
    @Param() params: CheckoutHoldReferenceDto,
  ): Promise<CheckoutHoldResponseDto> {
    return this.holds.findOne(params.reference);
  }
}
