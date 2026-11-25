import { StageColor } from '@crm/shared';

export interface StageColorMeta {
  value: StageColor;
  label: string;
  dotClass: string;
  badgeClass: string;
  ringClass: string;
}

/**
 * Statically declared Tailwind classes for all supported stage colors so
 * production CSS tree-shaking retains every color variant.
 */
export const STAGE_COLORS: readonly StageColorMeta[] = [
  {
    value: 'gray',
    label: 'Gray',
    dotClass: 'bg-gray-400 dark:bg-zinc-400',
    badgeClass:
      'bg-gray-100 text-gray-700 border-gray-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700',
    ringClass: 'ring-gray-500',
  },
  {
    value: 'blue',
    label: 'Blue',
    dotClass: 'bg-blue-500',
    badgeClass:
      'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800',
    ringClass: 'ring-blue-500',
  },
  {
    value: 'indigo',
    label: 'Indigo',
    dotClass: 'bg-indigo-500',
    badgeClass:
      'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800',
    ringClass: 'ring-indigo-500',
  },
  {
    value: 'purple',
    label: 'Purple',
    dotClass: 'bg-purple-500',
    badgeClass:
      'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800',
    ringClass: 'ring-purple-500',
  },
  {
    value: 'amber',
    label: 'Amber',
    dotClass: 'bg-amber-500',
    badgeClass:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
    ringClass: 'ring-amber-500',
  },
  {
    value: 'orange',
    label: 'Orange',
    dotClass: 'bg-orange-500',
    badgeClass:
      'bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800',
    ringClass: 'ring-orange-500',
  },
  {
    value: 'green',
    label: 'Green',
    dotClass: 'bg-green-500',
    badgeClass:
      'bg-green-50 text-green-700 border-green-200 dark:bg-green-950/50 dark:text-green-300 dark:border-green-800',
    ringClass: 'ring-green-500',
  },
  {
    value: 'red',
    label: 'Red',
    dotClass: 'bg-red-500',
    badgeClass:
      'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800',
    ringClass: 'ring-red-500',
  },
  {
    value: 'teal',
    label: 'Teal',
    dotClass: 'bg-teal-500',
    badgeClass:
      'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800',
    ringClass: 'ring-teal-500',
  },
  {
    value: 'pink',
    label: 'Pink',
    dotClass: 'bg-pink-500',
    badgeClass:
      'bg-pink-50 text-pink-700 border-pink-200 dark:bg-pink-950/50 dark:text-pink-300 dark:border-pink-800',
    ringClass: 'ring-pink-500',
  },
] as const;

const STAGE_COLOR_MAP: Record<StageColor, StageColorMeta> = {
  gray: STAGE_COLORS[0]!,
  blue: STAGE_COLORS[1]!,
  indigo: STAGE_COLORS[2]!,
  purple: STAGE_COLORS[3]!,
  amber: STAGE_COLORS[4]!,
  orange: STAGE_COLORS[5]!,
  green: STAGE_COLORS[6]!,
  red: STAGE_COLORS[7]!,
  teal: STAGE_COLORS[8]!,
  pink: STAGE_COLORS[9]!,
};

export function getStageColorMeta(color: string | null | undefined): StageColorMeta {
  if (color && color in STAGE_COLOR_MAP) {
    return STAGE_COLOR_MAP[color as StageColor];
  }
  return STAGE_COLOR_MAP.gray;
}
