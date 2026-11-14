import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import {
  revenueSummaryExample,
  revenueTrendsExample,
  revenueTransactionsExample,
  salesSummaryExample,
} from './revenue.examples';
import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { RequirePermissions } from '../auth/decorators/auth.decorators';
import {
  ApiProtectedErrors,
  ApiValidationError,
  ApiServiceUnavailableError,
} from '../common/http/swagger-error.decorators';
import {
  RevenueQueryDto,
  RevenueTrendsQueryDto,
  RevenueTransactionsQueryDto,
  RevenueSummaryResponseDto,
  RevenueTrendsResponseDto,
  RevenueTransactionsResponseDto,
  SalesQueryDto,
  SalesSummaryResponseDto,
} from './dto/revenue.dto';
import { RevenueService } from './revenue.service';

@ApiTags('Revenue')
@ApiBearerAuth()
@ApiProtectedErrors()
@ApiValidationError()
@ApiServiceUnavailableError('Rental ledger backfill is incomplete')
@RequirePermissions('revenue:read')
@Controller('revenue')
export class RevenueController {
  constructor(private readonly revenue: RevenueService) {}
  @Get('summary')
  @ApiOperation({
    summary: 'Cash received, completed refunds, and cumulative collection',
    description:
      'Inclusive Manila dates; both dates or neither; maximum 366 days. Cumulative figures use all sources and methods through generatedAt. Voids restate original periods.',
  })
  @ApiSuccessExample(RevenueSummaryResponseDto, revenueSummaryExample)
  @ZodResponse({ status: 200, type: RevenueSummaryResponseDto })
  summary(@Query() query: RevenueQueryDto) {
    return this.revenue.summary(query);
  }
  @Get('trends')
  @ApiOperation({
    summary: 'Zero-filled daily or monthly cash movements in Manila',
  })
  @ApiSuccessExample(RevenueTrendsResponseDto, revenueTrendsExample)
  @ZodResponse({ status: 200, type: RevenueTrendsResponseDto })
  trends(@Query() query: RevenueTrendsQueryDto) {
    return this.revenue.trends(query);
  }
  @Get('transactions')
  @ApiOperation({
    summary:
      'Paginated receipts and completed refunds, including voided records',
    description:
      'Voided rows retain original dates and amounts and are excluded from financial totals. Refund method is the payout method. Private evidence contents and URLs, contact data and internal reasons are excluded; hasEvidence indicates whether a private image is available.',
  })
  @ApiSuccessExample(RevenueTransactionsResponseDto, revenueTransactionsExample)
  @ZodResponse({ status: 200, type: RevenueTransactionsResponseDto })
  transactions(@Query() query: RevenueTransactionsQueryDto) {
    return this.revenue.transactions(query);
  }
  @Get('sales')
  @ApiOperation({
    summary:
      'Fixed completed-stay sales and separate retained cancellation fees',
    description:
      'Sales are recognized at checkout from immutable charge snapshots. Historical completed stays without snapshots are counted separately and excluded from sales totals.',
  })
  @ApiSuccessExample(SalesSummaryResponseDto, salesSummaryExample)
  @ZodResponse({ status: 200, type: SalesSummaryResponseDto })
  sales(@Query() query: SalesQueryDto) {
    return this.revenue.sales(query);
  }
}
