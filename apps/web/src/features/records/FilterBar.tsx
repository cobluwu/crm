import React from 'react';
import { Filter, Plus, X } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { FilterOption, ActiveFilter, getAllowedOperators, OPERATOR_LABELS } from './filter-helpers';
import { ListFilterOp } from '@crm/shared';

interface FilterBarProps {
  options: FilterOption[];
  filters: ActiveFilter[];
  onChange: (filters: ActiveFilter[]) => void;
}

export function FilterBar({ options, filters, onChange }: FilterBarProps) {
  const [isOpen, setIsOpen] = React.useState(false);

  const addFilter = () => {
    const firstOption = options[0];
    if (!firstOption) return;
    const allowedOps = getAllowedOperators(firstOption.type);
    const newFilter: ActiveFilter = {
      id: Math.random().toString(36).substring(2, 9),
      field: firstOption.field,
      op: allowedOps[0] || 'eq',
      value: '',
    };
    onChange([...filters, newFilter]);
    setIsOpen(true);
  };

  const updateFilter = (id: string, updates: Partial<ActiveFilter>) => {
    onChange(
      filters.map((f) => {
        if (f.id !== id) return f;
        const updated = { ...f, ...updates };
        // If field changed, adjust operator if not allowed
        if (updates.field) {
          const opt = options.find((o) => o.field === updates.field);
          if (opt) {
            const allowed = getAllowedOperators(opt.type);
            if (!allowed.includes(updated.op)) {
              updated.op = allowed[0] || 'eq';
            }
          }
        }
        return updated;
      }),
    );
  };

  const removeFilter = (id: string) => {
    const next = filters.filter((f) => f.id !== id);
    onChange(next);
    if (next.length === 0) setIsOpen(false);
  };

  const clearAll = () => {
    onChange([]);
    setIsOpen(false);
  };

  return (
    <div className="relative">
      <div className="flex items-center gap-1.5">
        <Button
          size="sm"
          variant={filters.length > 0 ? 'secondary' : 'outline'}
          onClick={() => (filters.length === 0 ? addFilter() : setIsOpen(!isOpen))}
          className="h-8 gap-1.5 text-xs font-normal"
        >
          <Filter className="h-3.5 w-3.5 text-content-muted" />
          <span>Filters</span>
          {filters.length > 0 && (
            <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-accent text-[10px] font-medium text-white px-1">
              {filters.length}
            </span>
          )}
        </Button>

        {filters.length > 0 && (
          <button
            onClick={clearAll}
            className="text-xs text-content-muted hover:text-content px-1.5 py-1 rounded"
          >
            Clear all
          </button>
        )}
      </div>

      {isOpen && (
        <div className="absolute left-0 top-9 z-40 w-auto min-w-[420px] max-w-[620px] rounded-lg border border-stroke bg-surface p-3 shadow-modal animate-in fade-in-0 duration-100">
          <div className="flex items-center justify-between pb-2 border-b border-stroke mb-3">
            <span className="text-xs font-medium text-content">Active Filters</span>
            <Button size="sm" variant="ghost" onClick={addFilter} className="h-6 text-xs gap-1 px-1.5 text-accent">
              <Plus className="h-3 w-3" />
              <span>Add filter</span>
            </Button>
          </div>

          <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
            {filters.map((filter) => {
              const currentOpt = options.find((o) => o.field === filter.field) || options[0];
              const currentType = currentOpt?.type || 'text';
              const allowedOps = getAllowedOperators(currentType);
              const isUnary = filter.op === 'is_empty' || filter.op === 'is_not_empty';

              return (
                <div key={filter.id} className="flex items-center gap-1.5 text-xs">
                  {/* Field select */}
                  <select
                    value={filter.field}
                    onChange={(e) => updateFilter(filter.id, { field: e.target.value })}
                    className="h-7 max-w-[140px] rounded border border-stroke bg-surface px-1.5 text-xs text-content outline-none focus:border-accent"
                  >
                    {options.map((opt) => (
                      <option key={opt.field} value={opt.field}>
                        {opt.label} {opt.isCustom ? '(Custom)' : ''}
                      </option>
                    ))}
                  </select>

                  {/* Operator select */}
                  <select
                    value={filter.op}
                    onChange={(e) => updateFilter(filter.id, { op: e.target.value as ListFilterOp })}
                    className="h-7 max-w-[130px] rounded border border-stroke bg-surface px-1.5 text-xs text-content outline-none focus:border-accent"
                  >
                    {allowedOps.map((op) => (
                      <option key={op} value={op}>
                        {OPERATOR_LABELS[op]}
                      </option>
                    ))}
                  </select>

                  {/* Value input (hidden for unary ops) */}
                  {!isUnary && (
                    <div className="flex-1">
                      {currentType === 'boolean' ? (
                        <select
                          value={String(filter.value)}
                          onChange={(e) => updateFilter(filter.id, { value: e.target.value === 'true' })}
                          className="h-7 w-full rounded border border-stroke bg-surface px-1.5 text-xs text-content outline-none focus:border-accent"
                        >
                          <option value="true">Yes / True</option>
                          <option value="false">No / False</option>
                        </select>
                      ) : currentType === 'select' && currentOpt?.options?.length ? (
                        <select
                          value={String(filter.value ?? '')}
                          onChange={(e) => updateFilter(filter.id, { value: e.target.value })}
                          className="h-7 w-full rounded border border-stroke bg-surface px-1.5 text-xs text-content outline-none focus:border-accent"
                        >
                          <option value="">Select option...</option>
                          {currentOpt.options.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : currentType === 'date' ? (
                        <input
                          type="date"
                          value={typeof filter.value === 'string' ? filter.value.substring(0, 10) : ''}
                          onChange={(e) => updateFilter(filter.id, { value: e.target.value })}
                          className="h-7 w-full rounded border border-stroke bg-surface px-1.5 text-xs text-content outline-none focus:border-accent"
                        />
                      ) : currentType === 'number' || currentType === 'currency' ? (
                        <input
                          type="number"
                          placeholder="Value..."
                          value={filter.value !== undefined ? String(filter.value) : ''}
                          onChange={(e) => updateFilter(filter.id, { value: e.target.value === '' ? '' : Number(e.target.value) })}
                          className="h-7 w-full rounded border border-stroke bg-surface px-1.5 text-xs text-content outline-none focus:border-accent"
                        />
                      ) : (
                        <input
                          type="text"
                          placeholder="Value..."
                          value={typeof filter.value === 'string' ? filter.value : ''}
                          onChange={(e) => updateFilter(filter.id, { value: e.target.value })}
                          className="h-7 w-full rounded border border-stroke bg-surface px-1.5 text-xs text-content outline-none focus:border-accent"
                        />
                      )}
                    </div>
                  )}

                  <button
                    onClick={() => removeFilter(filter.id)}
                    className="p-1 text-content-faint hover:text-danger rounded"
                    title="Remove filter"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
