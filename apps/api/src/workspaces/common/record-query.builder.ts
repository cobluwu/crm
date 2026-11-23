import { BadRequestException } from '@nestjs/common';
import { Prisma, FieldDefinition } from '@prisma/client';
import { FilterItem, ListFilterOp } from '@crm/shared';

export interface QueryBuildOptions {
  objectType: 'company' | 'person';
  workspaceId: string;
  limit: number;
  offset: number;
  search?: string;
  sortBy: string;
  sortOrder: 'asc' | 'desc';
  filters?: FilterItem[];
  activeDefinitions: FieldDefinition[];
}

export interface BuiltRecordQueries {
  itemsQuery: Prisma.Sql;
  countQuery: Prisma.Sql;
}

interface CoreFieldConfig {
  column: Prisma.Sql;
  type: 'string' | 'number' | 'date' | 'uuid';
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validateUuid(val: unknown, fieldName: string): string {
  if (typeof val !== 'string' || !UUID_REGEX.test(val)) {
    throw new BadRequestException(
      `Filter value for "${fieldName}" must be a valid UUID`,
    );
  }
  return val;
}

const ISO_DATE_REGEX =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

function validateIsoDate(val: unknown, fieldName: string): string {
  if (typeof val !== 'string') {
    throw new BadRequestException(
      `Filter value for "${fieldName}" must be a valid ISO-8601 date string`,
    );
  }
  const trimmed = val.trim();
  const timestamp = Date.parse(trimmed);
  if (isNaN(timestamp) || !ISO_DATE_REGEX.test(trimmed)) {
    throw new BadRequestException(
      `Filter value for "${fieldName}" must be a valid ISO-8601 date string`,
    );
  }
  return trimmed;
}

function validateNumber(val: unknown, fieldName: string): number {
  if (
    typeof val === 'boolean' ||
    val === null ||
    val === undefined ||
    Array.isArray(val)
  ) {
    throw new BadRequestException(
      `Filter value for "${fieldName}" must be a number`,
    );
  }
  const num = Number(val);
  if (!Number.isFinite(num)) {
    throw new BadRequestException(
      `Filter value for "${fieldName}" must be a finite number`,
    );
  }
  return num;
}

function validateBoolean(val: unknown, fieldName: string): boolean {
  if (val === true || val === 'true') return true;
  if (val === false || val === 'false') return false;
  throw new BadRequestException(
    `Filter value for "${fieldName}" must be a boolean`,
  );
}

const COMPANY_CORE_FIELDS: Record<string, CoreFieldConfig> = {
  id: { column: Prisma.sql`c.id`, type: 'uuid' },
  name: { column: Prisma.sql`c.name`, type: 'string' },
  domain: { column: Prisma.sql`c.domain`, type: 'string' },
  industry: { column: Prisma.sql`c.industry`, type: 'string' },
  employees: { column: Prisma.sql`c.employees`, type: 'number' },
  city: { column: Prisma.sql`c.city`, type: 'string' },
  country: { column: Prisma.sql`c.country`, type: 'string' },
  created_at: { column: Prisma.sql`c.created_at`, type: 'date' },
  updated_at: { column: Prisma.sql`c.updated_at`, type: 'date' },
};

const PERSON_CORE_FIELDS: Record<string, CoreFieldConfig> = {
  id: { column: Prisma.sql`p.id`, type: 'uuid' },
  first_name: { column: Prisma.sql`p.first_name`, type: 'string' },
  last_name: { column: Prisma.sql`p.last_name`, type: 'string' },
  email: { column: Prisma.sql`p.email`, type: 'string' },
  phone: { column: Prisma.sql`p.phone`, type: 'string' },
  job_title: { column: Prisma.sql`p.job_title`, type: 'string' },
  city: { column: Prisma.sql`p.city`, type: 'string' },
  company_id: { column: Prisma.sql`p.company_id`, type: 'uuid' },
  created_at: { column: Prisma.sql`p.created_at`, type: 'date' },
  updated_at: { column: Prisma.sql`p.updated_at`, type: 'date' },
};

/**
 * Escapes PostgreSQL LIKE/ILIKE special pattern characters (\, %, _).
 */
export function escapeIlike(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/%/g, '\\%')
    .replace(/_/g, '\\_');
}

export function buildRecordQueries(options: QueryBuildOptions): BuiltRecordQueries {
  const {
    objectType,
    workspaceId,
    limit,
    offset,
    search,
    sortBy,
    sortOrder,
    filters = [],
    activeDefinitions,
  } = options;

  // Validate pagination
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  const safeOffset = Math.max(0, Math.floor(offset));
  const orderDirection =
    sortOrder.toLowerCase() === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;

  const isCompany = objectType === 'company';
  const tableAlias = isCompany ? Prisma.sql`c` : Prisma.sql`p`;
  const coreFieldsMap = isCompany ? COMPANY_CORE_FIELDS : PERSON_CORE_FIELDS;

  // Active custom field map (excludes archived)
  const activeCustomFieldMap = new Map<string, FieldDefinition>();
  for (const def of activeDefinitions) {
    if (!def.archivedAt) {
      activeCustomFieldMap.set(def.key, def);
    }
  }

  // Base conditions: workspace isolation & soft-delete filter
  const whereConditions: Prisma.Sql[] = [
    Prisma.sql`${tableAlias}.workspace_id = ${workspaceId}::uuid`,
    Prisma.sql`${tableAlias}.deleted_at IS NULL`,
  ];

  // 1. Search condition
  if (search && search.trim().length > 0) {
    const trimmed = search.trim();
    if (trimmed.length > 100) {
      throw new BadRequestException(
        'Search string exceeds maximum length of 100 characters',
      );
    }
    const escaped = escapeIlike(trimmed);
    const pattern = `%${escaped}%`;

    if (isCompany) {
      whereConditions.push(
        Prisma.sql`(c.name ILIKE ${pattern} OR (c.domain IS NOT NULL AND c.domain ILIKE ${pattern}))`,
      );
    } else {
      whereConditions.push(
        Prisma.sql`(p.first_name ILIKE ${pattern} OR (p.last_name IS NOT NULL AND p.last_name ILIKE ${pattern}) OR (p.email IS NOT NULL AND p.email ILIKE ${pattern}))`,
      );
    }
  }

  // 2. Filter conditions
  for (const filter of filters) {
    const fieldName = filter.field?.trim();
    if (!fieldName) {
      throw new BadRequestException('Filter field name cannot be empty');
    }

    const coreField = coreFieldsMap[fieldName];
    const customDef = activeCustomFieldMap.get(fieldName);

    if (!coreField && !customDef) {
      throw new BadRequestException(`Invalid filter field: "${fieldName}"`);
    }

    const condition = buildFilterCondition(
      tableAlias,
      fieldName,
      filter.op,
      filter.value,
      coreField,
      customDef,
    );
    whereConditions.push(condition);
  }

  // 3. Sorting expression with stable tiebreaker
  const sortExpr = buildSortExpression(
    tableAlias,
    sortBy,
    coreFieldsMap,
    activeCustomFieldMap,
  );

  const whereClause = Prisma.join(whereConditions, ' AND ');

  // 4. Construct SQL statements with stable tiebreaker (, <alias>.id ASC)
  if (isCompany) {
    const itemsQuery = Prisma.sql`
      SELECT 
        c.id,
        c.workspace_id AS "workspaceId",
        c.name,
        c.domain,
        c.industry,
        c.employees,
        c.city,
        c.country,
        c.custom_fields AS "customFields",
        c.created_by AS "createdBy",
        c.created_at AS "createdAt",
        c.updated_at AS "updatedAt",
        (
          SELECT COUNT(*)::int 
          FROM people p2 
          WHERE p2.company_id = c.id 
            AND p2.workspace_id = c.workspace_id 
            AND p2.deleted_at IS NULL
        ) AS "peopleCount"
      FROM companies c
      WHERE ${whereClause}
      ORDER BY ${sortExpr} ${orderDirection} NULLS LAST, c.id ASC
      LIMIT ${safeLimit} OFFSET ${safeOffset}
    `;

    const countQuery = Prisma.sql`
      SELECT COUNT(*)::int AS count
      FROM companies c
      WHERE ${whereClause}
    `;

    return { itemsQuery, countQuery };
  } else {
    const itemsQuery = Prisma.sql`
      SELECT 
        p.id,
        p.workspace_id AS "workspaceId",
        p.first_name AS "firstName",
        p.last_name AS "lastName",
        p.email,
        p.phone,
        p.job_title AS "jobTitle",
        p.city,
        p.company_id AS "companyId",
        p.custom_fields AS "customFields",
        p.created_by AS "createdBy",
        p.created_at AS "createdAt",
        p.updated_at AS "updatedAt",
        comp.id AS "comp_id",
        comp.name AS "comp_name",
        comp.domain AS "comp_domain"
      FROM people p
      LEFT JOIN companies comp 
        ON comp.id = p.company_id 
       AND comp.workspace_id = p.workspace_id 
       AND comp.deleted_at IS NULL
      WHERE ${whereClause}
      ORDER BY ${sortExpr} ${orderDirection} NULLS LAST, p.id ASC
      LIMIT ${safeLimit} OFFSET ${safeOffset}
    `;

    const countQuery = Prisma.sql`
      SELECT COUNT(*)::int AS count
      FROM people p
      WHERE ${whereClause}
    `;

    return { itemsQuery, countQuery };
  }
}

function buildFilterCondition(
  tableAlias: Prisma.Sql,
  fieldName: string,
  op: ListFilterOp,
  value: unknown,
  coreField?: CoreFieldConfig,
  customDef?: FieldDefinition,
): Prisma.Sql {
  // Validate operator "in" array size limit (max 100)
  if (op === 'in') {
    if (!Array.isArray(value)) {
      throw new BadRequestException(
        `Filter value for operator "in" on field "${fieldName}" must be an array`,
      );
    }
    if (value.length > 100) {
      throw new BadRequestException(
        `Filter operator "in" on field "${fieldName}" cannot exceed 100 values`,
      );
    }
    if (value.length === 0) {
      return Prisma.sql`1=0`;
    }
  }

  if (coreField) {
    const col = coreField.column;
    const type = coreField.type;

    switch (op) {
      case 'eq':
        if (type === 'uuid') {
          const uuid = validateUuid(value, fieldName);
          return Prisma.sql`${col} = ${uuid}::uuid`;
        }
        if (type === 'number') {
          const num = validateNumber(value, fieldName);
          return Prisma.sql`${col} = ${num}`;
        }
        if (type === 'date') {
          const isoDate = validateIsoDate(value, fieldName);
          return Prisma.sql`${col} = ${isoDate}::timestamptz`;
        }
        return Prisma.sql`${col} = ${String(value)}`;

      case 'neq':
        if (type === 'uuid') {
          const uuid = validateUuid(value, fieldName);
          return Prisma.sql`(${col} IS NULL OR ${col} != ${uuid}::uuid)`;
        }
        if (type === 'number') {
          const num = validateNumber(value, fieldName);
          return Prisma.sql`(${col} IS NULL OR ${col} != ${num})`;
        }
        if (type === 'date') {
          const isoDate = validateIsoDate(value, fieldName);
          return Prisma.sql`(${col} IS NULL OR ${col} != ${isoDate}::timestamptz)`;
        }
        return Prisma.sql`(${col} IS NULL OR ${col} != ${String(value)})`;

      case 'contains':
        if (type === 'uuid') {
          throw new BadRequestException(
            `Operator "contains" is not supported on UUID field "${fieldName}"`,
          );
        }
        return Prisma.sql`${col} ILIKE ${'%' + escapeIlike(String(value ?? '')) + '%'}`;

      case 'gt':
        if (type === 'number') {
          const num = validateNumber(value, fieldName);
          return Prisma.sql`${col} > ${num}`;
        }
        if (type === 'date') {
          const isoDate = validateIsoDate(value, fieldName);
          return Prisma.sql`${col} > ${isoDate}::timestamptz`;
        }
        throw new BadRequestException(
          `Operator "gt" is not supported on field "${fieldName}"`,
        );

      case 'lt':
        if (type === 'number') {
          const num = validateNumber(value, fieldName);
          return Prisma.sql`${col} < ${num}`;
        }
        if (type === 'date') {
          const isoDate = validateIsoDate(value, fieldName);
          return Prisma.sql`${col} < ${isoDate}::timestamptz`;
        }
        throw new BadRequestException(
          `Operator "lt" is not supported on field "${fieldName}"`,
        );

      case 'in': {
        const arr = value as unknown[];
        if (type === 'uuid') {
          const validUuids = arr.map((item) => validateUuid(item, fieldName));
          return Prisma.sql`${col} = ANY(${validUuids}::uuid[])`;
        }
        if (type === 'number') {
          const nums = arr.map((item) => validateNumber(item, fieldName));
          return Prisma.sql`${col} = ANY(${nums}::numeric[])`;
        }
        if (type === 'date') {
          const dates = arr.map((item) => validateIsoDate(item, fieldName));
          return Prisma.sql`${col} = ANY(${dates}::timestamptz[])`;
        }
        return Prisma.sql`${col} = ANY(${arr.map(String)}::text[])`;
      }

      case 'is_empty':
        if (type === 'string') {
          return Prisma.sql`(${col} IS NULL OR ${col} = '')`;
        }
        return Prisma.sql`${col} IS NULL`;

      case 'is_not_empty':
        if (type === 'string') {
          return Prisma.sql`(${col} IS NOT NULL AND ${col} != '')`;
        }
        return Prisma.sql`${col} IS NOT NULL`;

      default:
        throw new BadRequestException(`Unsupported filter operator "${op}"`);
    }
  }

  // Custom field condition
  if (customDef) {
    const key = customDef.key;
    const defType = customDef.type;

    switch (op) {
      case 'eq':
        if (defType === 'number') {
          const num = validateNumber(value, fieldName);
          return Prisma.sql`(${tableAlias}.custom_fields ->> ${key})::numeric = ${num}`;
        }
        if (defType === 'boolean') {
          const bool = validateBoolean(value, fieldName);
          return Prisma.sql`(${tableAlias}.custom_fields ->> ${key})::boolean = ${bool}`;
        }
        if (defType === 'date') {
          const isoDate = validateIsoDate(value, fieldName);
          return Prisma.sql`(${tableAlias}.custom_fields ->> ${key})::timestamptz = ${isoDate}::timestamptz`;
        }
        if (defType === 'currency') {
          const num = validateNumber(value, fieldName);
          return Prisma.sql`(${tableAlias}.custom_fields -> ${key} ->> 'amount')::numeric = ${num}`;
        }
        return Prisma.sql`(${tableAlias}.custom_fields ->> ${key}) = ${String(value)}`;

      case 'neq':
        if (defType === 'number') {
          const num = validateNumber(value, fieldName);
          return Prisma.sql`(${tableAlias}.custom_fields ->> ${key} IS NULL OR (${tableAlias}.custom_fields ->> ${key})::numeric != ${num})`;
        }
        if (defType === 'boolean') {
          const bool = validateBoolean(value, fieldName);
          return Prisma.sql`(${tableAlias}.custom_fields ->> ${key} IS NULL OR (${tableAlias}.custom_fields ->> ${key})::boolean != ${bool})`;
        }
        if (defType === 'date') {
          const isoDate = validateIsoDate(value, fieldName);
          return Prisma.sql`(${tableAlias}.custom_fields ->> ${key} IS NULL OR (${tableAlias}.custom_fields ->> ${key})::timestamptz != ${isoDate}::timestamptz)`;
        }
        if (defType === 'currency') {
          const num = validateNumber(value, fieldName);
          return Prisma.sql`(${tableAlias}.custom_fields -> ${key} ->> 'amount' IS NULL OR (${tableAlias}.custom_fields -> ${key} ->> 'amount')::numeric != ${num})`;
        }
        return Prisma.sql`(${tableAlias}.custom_fields ->> ${key} IS NULL OR (${tableAlias}.custom_fields ->> ${key}) != ${String(value)})`;

      case 'contains':
        return Prisma.sql`(${tableAlias}.custom_fields ->> ${key}) ILIKE ${'%' + escapeIlike(String(value ?? '')) + '%'}`;

      case 'gt':
        if (defType === 'number') {
          const num = validateNumber(value, fieldName);
          return Prisma.sql`(${tableAlias}.custom_fields ->> ${key})::numeric > ${num}`;
        }
        if (defType === 'date') {
          const isoDate = validateIsoDate(value, fieldName);
          return Prisma.sql`(${tableAlias}.custom_fields ->> ${key})::timestamptz > ${isoDate}::timestamptz`;
        }
        if (defType === 'currency') {
          const num = validateNumber(value, fieldName);
          return Prisma.sql`(${tableAlias}.custom_fields -> ${key} ->> 'amount')::numeric > ${num}`;
        }
        throw new BadRequestException(
          `Operator "gt" is only valid on number, date, or currency custom fields`,
        );

      case 'lt':
        if (defType === 'number') {
          const num = validateNumber(value, fieldName);
          return Prisma.sql`(${tableAlias}.custom_fields ->> ${key})::numeric < ${num}`;
        }
        if (defType === 'date') {
          const isoDate = validateIsoDate(value, fieldName);
          return Prisma.sql`(${tableAlias}.custom_fields ->> ${key})::timestamptz < ${isoDate}::timestamptz`;
        }
        if (defType === 'currency') {
          const num = validateNumber(value, fieldName);
          return Prisma.sql`(${tableAlias}.custom_fields -> ${key} ->> 'amount')::numeric < ${num}`;
        }
        throw new BadRequestException(
          `Operator "lt" is only valid on number, date, or currency custom fields`,
        );

      case 'in': {
        const arr = value as unknown[];
        if (defType === 'number') {
          const nums = arr.map((item) => validateNumber(item, fieldName));
          return Prisma.sql`(${tableAlias}.custom_fields ->> ${key})::numeric = ANY(${nums}::numeric[])`;
        }
        if (defType === 'date') {
          const dates = arr.map((item) => validateIsoDate(item, fieldName));
          return Prisma.sql`(${tableAlias}.custom_fields ->> ${key})::timestamptz = ANY(${dates}::timestamptz[])`;
        }
        return Prisma.sql`(${tableAlias}.custom_fields ->> ${key}) = ANY(${arr.map(String)}::text[])`;
      }

      case 'is_empty':
        return Prisma.sql`(${tableAlias}.custom_fields -> ${key} IS NULL OR ${tableAlias}.custom_fields ->> ${key} = '')`;

      case 'is_not_empty':
        return Prisma.sql`(${tableAlias}.custom_fields -> ${key} IS NOT NULL AND ${tableAlias}.custom_fields ->> ${key} != '')`;

      default:
        throw new BadRequestException(`Unsupported filter operator "${op}"`);
    }
  }

  throw new BadRequestException(`Invalid filter field "${fieldName}"`);
}

function buildSortExpression(
  tableAlias: Prisma.Sql,
  sortBy: string,
  coreFieldsMap: Record<string, CoreFieldConfig>,
  activeCustomFieldMap: Map<string, FieldDefinition>,
): Prisma.Sql {
  const safeSortField = sortBy?.trim() || 'created_at';
  const coreField = coreFieldsMap[safeSortField];

  if (coreField) {
    return coreField.column;
  }

  const customDef = activeCustomFieldMap.get(safeSortField);
  if (customDef) {
    const key = customDef.key;
    const defType = customDef.type;

    if (defType === 'number') {
      return Prisma.sql`(${tableAlias}.custom_fields ->> ${key})::numeric`;
    }
    if (defType === 'date') {
      return Prisma.sql`(${tableAlias}.custom_fields ->> ${key})::timestamptz`;
    }
    if (defType === 'boolean') {
      return Prisma.sql`(${tableAlias}.custom_fields ->> ${key})::boolean`;
    }
    if (defType === 'currency') {
      return Prisma.sql`(${tableAlias}.custom_fields -> ${key} ->> 'amount')::numeric`;
    }
    return Prisma.sql`(${tableAlias}.custom_fields ->> ${key})`;
  }

  throw new BadRequestException(`Invalid sort_by field: "${safeSortField}"`);
}
