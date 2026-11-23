import { BadRequestException } from '@nestjs/common';
import { FieldDefinition } from '@prisma/client';
import { FieldType } from '@crm/shared';

const MAX_CUSTOM_FIELDS_BYTE_SIZE = 16384; // 16 KB

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^\+?[0-9\s\-\(\)\.]{3,50}$/;

export function validateCustomFields(
  customFieldsInput: unknown,
  activeDefinitions: FieldDefinition[],
): Record<string, unknown> {
  if (customFieldsInput === undefined || customFieldsInput === null) {
    return {};
  }

  if (typeof customFieldsInput !== 'object' || Array.isArray(customFieldsInput)) {
    throw new BadRequestException('custom_fields must be a key-value object');
  }

  const rawBytes = Buffer.byteLength(JSON.stringify(customFieldsInput), 'utf8');
  if (rawBytes > MAX_CUSTOM_FIELDS_BYTE_SIZE) {
    throw new BadRequestException(
      `custom_fields size (${rawBytes} bytes) exceeds the maximum allowed limit of ${MAX_CUSTOM_FIELDS_BYTE_SIZE} bytes (16KB)`,
    );
  }

  const activeDefsByKey = new Map<string, FieldDefinition>();
  for (const def of activeDefinitions) {
    if (!def.archivedAt) {
      activeDefsByKey.set(def.key, def);
    }
  }

  const inputObj = customFieldsInput as Record<string, unknown>;
  const validated: Record<string, unknown> = {};

  for (const [key, val] of Object.entries(inputObj)) {
    const def = activeDefsByKey.get(key);
    if (!def) {
      throw new BadRequestException(
        `Unknown or archived custom field key: "${key}"`,
      );
    }

    // null or undefined means clearing the value
    if (val === null || val === undefined) {
      validated[key] = null;
      continue;
    }

    validateFieldValue(key, val, def);
    validated[key] = val;
  }

  return validated;
}

function validateFieldValue(key: string, val: unknown, def: FieldDefinition): void {
  const type = def.type as FieldType;

  switch (type) {
    case 'text': {
      if (typeof val !== 'string') {
        throw new BadRequestException(`Field "${key}" must be a string`);
      }
      if (val.length > 1000) {
        throw new BadRequestException(
          `Field "${key}" text length cannot exceed 1000 characters`,
        );
      }
      break;
    }

    case 'number': {
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        throw new BadRequestException(
          `Field "${key}" must be a finite number`,
        );
      }
      break;
    }

    case 'boolean': {
      if (typeof val !== 'boolean') {
        throw new BadRequestException(`Field "${key}" must be a boolean`);
      }
      break;
    }

    case 'date': {
      if (typeof val !== 'string') {
        throw new BadRequestException(
          `Field "${key}" must be an ISO-8601 date string`,
        );
      }
      const timestamp = Date.parse(val);
      if (isNaN(timestamp)) {
        throw new BadRequestException(
          `Field "${key}" contains an invalid ISO-8601 date: "${val}"`,
        );
      }
      break;
    }

    case 'select': {
      if (typeof val !== 'string') {
        throw new BadRequestException(`Field "${key}" must be a string`);
      }
      const allowedOptions = Array.isArray(def.options) ? (def.options as string[]) : [];
      if (!allowedOptions.includes(val)) {
        throw new BadRequestException(
          `Field "${key}" value "${val}" is not one of the allowed options: ${allowedOptions.join(', ')}`,
        );
      }
      break;
    }

    case 'multi_select': {
      if (!Array.isArray(val)) {
        throw new BadRequestException(
          `Field "${key}" must be an array of selected options`,
        );
      }
      if (val.length > 50) {
        throw new BadRequestException(
          `Field "${key}" cannot have more than 50 selected options`,
        );
      }
      const allowedOptions = Array.isArray(def.options) ? (def.options as string[]) : [];
      for (const item of val) {
        if (typeof item !== 'string' || !allowedOptions.includes(item)) {
          throw new BadRequestException(
            `Field "${key}" value contains invalid option "${item}". Allowed options: ${allowedOptions.join(', ')}`,
          );
        }
      }
      break;
    }

    case 'url': {
      if (typeof val !== 'string') {
        throw new BadRequestException(`Field "${key}" must be a URL string`);
      }
      try {
        const parsed = new URL(val);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          throw new BadRequestException(
            `Field "${key}" URL must use http or https protocol (rejected: "${parsed.protocol}")`,
          );
        }
      } catch {
        throw new BadRequestException(
          `Field "${key}" contains an invalid URL: "${val}"`,
        );
      }
      break;
    }

    case 'email': {
      if (typeof val !== 'string' || !EMAIL_REGEX.test(val)) {
        throw new BadRequestException(
          `Field "${key}" must be a valid email address`,
        );
      }
      break;
    }

    case 'phone': {
      if (typeof val !== 'string' || !PHONE_REGEX.test(val)) {
        throw new BadRequestException(
          `Field "${key}" must be a valid phone number`,
        );
      }
      break;
    }

    case 'currency': {
      if (typeof val !== 'object' || val === null || Array.isArray(val)) {
        throw new BadRequestException(
          `Field "${key}" must be an object with shape { amount: number, currency: string }`,
        );
      }
      const currObj = val as { amount?: unknown; currency?: unknown };
      if (typeof currObj.amount !== 'number' || !Number.isFinite(currObj.amount)) {
        throw new BadRequestException(
          `Field "${key}" amount must be a finite number`,
        );
      }
      if (
        typeof currObj.currency !== 'string' ||
        !/^[A-Z]{3}$/.test(currObj.currency)
      ) {
        throw new BadRequestException(
          `Field "${key}" currency must be a 3-letter uppercase ISO currency code (e.g. USD, EUR)`,
        );
      }
      break;
    }

    default:
      throw new BadRequestException(`Unsupported field type for "${key}"`);
  }
}
