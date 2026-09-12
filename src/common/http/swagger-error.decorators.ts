import { HttpStatus, applyDecorators } from '@nestjs/common';
import { ApiExtraModels, ApiResponse, getSchemaPath } from '@nestjs/swagger';
import { HttpErrorResponseDto } from './error-response.dto';

const errorNames: Partial<Record<HttpStatus, string>> = {
  [HttpStatus.BAD_REQUEST]: 'Bad Request',
  [HttpStatus.UNAUTHORIZED]: 'Unauthorized',
  [HttpStatus.FORBIDDEN]: 'Forbidden',
  [HttpStatus.NOT_FOUND]: 'Not Found',
  [HttpStatus.CONFLICT]: 'Conflict',
  [HttpStatus.GONE]: 'Gone',
  [HttpStatus.TOO_MANY_REQUESTS]: 'Too Many Requests',
  [HttpStatus.BAD_GATEWAY]: 'Bad Gateway',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'Service Unavailable',
};

const validationExample = {
  statusCode: HttpStatus.BAD_REQUEST,
  message: 'Request validation failed',
  error: 'Bad Request',
  errors: [
    {
      code: 'invalid_format',
      message: 'Invalid UUID',
      path: ['imageIds', 0],
    },
  ],
};

type SwaggerExamples = Record<
  string,
  { summary: string; value: Record<string, unknown> }
>;

function errorExamples(
  status: HttpStatus,
  description: string,
): SwaggerExamples {
  const documentedError = {
    summary: description,
    value: {
      statusCode: status,
      message: description,
      error: errorNames[status] ?? 'Error',
    },
  };

  if (status !== HttpStatus.BAD_REQUEST) {
    return { error: documentedError };
  }

  return {
    validation: {
      summary: 'Zod request validation failed',
      value: validationExample,
    },
    businessRule: documentedError,
  };
}

function ApiErrorResponse(status: HttpStatus, description: string) {
  return applyDecorators(
    ApiExtraModels(HttpErrorResponseDto),
    ApiResponse({
      status,
      description,
      content: {
        'application/json': {
          schema: { $ref: getSchemaPath(HttpErrorResponseDto) },
          examples: errorExamples(status, description),
        },
      },
    }),
  );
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

export const ApiGoneError = (description: string) =>
  ApiErrorResponse(HttpStatus.GONE, description);
