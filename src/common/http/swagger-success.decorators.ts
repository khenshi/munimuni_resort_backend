import { HttpStatus, Type, applyDecorators } from '@nestjs/common';
import { ApiExtraModels, ApiResponse, getSchemaPath } from '@nestjs/swagger';

type ZodResponseModel = Type<unknown> & { Output?: Type<unknown> };

export const ApiSuccessExample = (
  type: ZodResponseModel,
  example: object,
  status: HttpStatus = HttpStatus.OK,
) => {
  const responseModel = type.Output ?? type;

  return applyDecorators(
    ApiExtraModels(responseModel),
    ApiResponse({
      status,
      content: {
        'application/json': {
          schema: { $ref: getSchemaPath(responseModel) },
          examples: {
            success: {
              summary: 'Successful response',
              value: example,
            },
          },
        },
      },
    }),
  );
};
