import { FieldType, ListFilterOp } from '@crm/shared';

export interface FilterOption {
  field: string;
  label: string;
  type: FieldType | 'uuid';
  isCustom?: boolean;
  options?: string[];
}

export interface ActiveFilter {
  id: string;
  field: string;
  op: ListFilterOp;
  value: unknown;
}

export const OPERATOR_LABELS: Record<ListFilterOp, string> = {
  eq: 'is',
  neq: 'is not',
  contains: 'contains',
  gt: 'is greater than',
  lt: 'is less than',
  in: 'is in list',
  is_empty: 'is empty',
  is_not_empty: 'is not empty',
};

export function getAllowedOperators(type: FieldType | 'uuid'): ListFilterOp[] {
  switch (type) {
    case 'number':
    case 'currency':
      return ['eq', 'neq', 'gt', 'lt', 'is_empty', 'is_not_empty'];

    case 'date':
      return ['eq', 'neq', 'gt', 'lt', 'is_empty', 'is_not_empty'];

    case 'boolean':
      return ['eq', 'neq'];

    case 'select':
      return ['eq', 'neq', 'in', 'is_empty', 'is_not_empty'];

    case 'multi_select':
      return ['contains', 'is_empty', 'is_not_empty'];

    case 'uuid':
      return ['eq', 'in', 'is_empty', 'is_not_empty'];

    case 'text':
    case 'email':
    case 'phone':
    case 'url':
    default:
      return ['eq', 'neq', 'contains', 'is_empty', 'is_not_empty'];
  }
}
