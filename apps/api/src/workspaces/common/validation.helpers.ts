import { BadRequestException } from '@nestjs/common';
import { isValidUuid } from '../../common/utils/uuid';

export function assertUuidParam(value: string, label: string): void {
  if (!isValidUuid(value)) {
    throw new BadRequestException(`Invalid ${label} ID format`);
  }
}

export function parseOrThrow<T>(
  schema: {
    safeParse: (
      data: unknown,
    ) =>
      | { success: true; data: T }
      | {
          success: false;
          error: { flatten: () => { fieldErrors: unknown; formErrors: unknown } };
        };
  },
  raw: unknown,
): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const flattened = result.error.flatten();
    throw new BadRequestException({
      message: 'Validation failed',
      details: {
        fieldErrors: flattened.fieldErrors,
        ...(Array.isArray(flattened.formErrors) && flattened.formErrors.length > 0
          ? { formErrors: flattened.formErrors }
          : {}),
      },
    });
  }
  return result.data;
}
