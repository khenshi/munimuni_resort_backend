import { HttpStatus, applyDecorators } from '@nestjs/common';
import { ApiResponse } from '@nestjs/swagger';
import { HttpErrorResponseDto } from './error-response.dto';

function ApiErrorResponse(status: HttpStatus, description: string) {
  return ApiResponse({ status, description, type: HttpErrorResponseDto });
}

export const ApiProtectedErrors = () =>
  applyDecorators(
    ApiErrorResponse(
      HttpStatus.UNAUTHORIZED,
      'Access token is missing or invalid',
    ),
    ApiErrorResponse(HttpStatus.FORBIDDEN, 'Access is not allowed'),
    ApiErrorResponse(HttpStatus.TOO_MANY_REQUESTS, 'Rate limit exceeded'),
  );

export const ApiValidationError = () =>
  ApiErrorResponse(
    HttpStatus.BAD_REQUEST,
    'Request validation or business rule failed',
  );

export const ApiUnauthorizedError = (description: string) =>
  ApiErrorResponse(HttpStatus.UNAUTHORIZED, description);

export const ApiForbiddenError = (description: string) =>
  ApiErrorResponse(HttpStatus.FORBIDDEN, description);

export const ApiNotFoundError = (description: string) =>
  ApiErrorResponse(HttpStatus.NOT_FOUND, description);

export const ApiConflictError = (description: string) =>
  ApiErrorResponse(HttpStatus.CONFLICT, description);

export const ApiBadGatewayError = (description: string) =>
  ApiErrorResponse(HttpStatus.BAD_GATEWAY, description);

export const ApiRateLimitError = () =>
  ApiErrorResponse(HttpStatus.TOO_MANY_REQUESTS, 'Rate limit exceeded');

export const ApiServiceUnavailableError = (description: string) =>
  ApiErrorResponse(HttpStatus.SERVICE_UNAVAILABLE, description);
