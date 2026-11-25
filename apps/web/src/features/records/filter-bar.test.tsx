import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { FilterBar } from './FilterBar';
import { FilterOption, ActiveFilter, getAllowedOperators } from './filter-helpers';

describe('FilterBar Component', () => {
  const options: FilterOption[] = [
    { field: 'name', label: 'Name', type: 'text' },
    { field: 'age', label: 'Age', type: 'number' },
    { field: 'birthday', label: 'Birthday', type: 'date' },
    { field: 'isActive', label: 'Active', type: 'boolean' },
    { field: 'website', label: 'Website', type: 'url' },
  ];

  it('correctly maps allowed operators per field type in filter-helpers', () => {
    const textOps = getAllowedOperators('text');
    expect(textOps).toContain('contains');
    expect(textOps).not.toContain('gt');
    expect(textOps).not.toContain('lt');

    const numberOps = getAllowedOperators('number');
    expect(numberOps).toContain('gt');
    expect(numberOps).toContain('lt');
    expect(numberOps).not.toContain('contains');

    const dateOps = getAllowedOperators('date');
    expect(dateOps).toContain('gt');
    expect(dateOps).toContain('lt');
    expect(dateOps).not.toContain('in');
    expect(dateOps).not.toContain('contains');

    const boolOps = getAllowedOperators('boolean');
    expect(boolOps).toEqual(['eq', 'neq']);
  });

  it('renders filter trigger button showing count when filters exist', () => {
    const filters: ActiveFilter[] = [
      { id: '1', field: 'name', op: 'contains', value: 'Alice' },
    ];
    render(
      <FilterBar
        options={options}
        filters={filters}
        onChange={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: /Filters/i })).toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
  });

  it('calls onChange with new filter when Add Filter is triggered', () => {
    const onChange = vi.fn();
    render(
      <FilterBar
        options={options}
        filters={[]}
        onChange={onChange}
      />,
    );

    // When filters are empty, clicking "Filters" automatically adds the first filter and opens the menu
    const filterBtn = screen.getByRole('button', { name: /Filters/i });
    fireEvent.click(filterBtn);

    expect(onChange).toHaveBeenCalledTimes(1);
    const addedFilter = onChange.mock.calls[0]?.[0]?.[0];
    expect(addedFilter).toBeDefined();
    expect(addedFilter.field).toBe('name');
    expect(addedFilter.op).toBe('eq');
  });

  it('allows removing an active filter', () => {
    const onChange = vi.fn();
    const filters: ActiveFilter[] = [
      { id: 'f-1', field: 'name', op: 'eq', value: 'Test' },
    ];
    render(
      <FilterBar
        options={options}
        filters={filters}
        onChange={onChange}
      />,
    );

    // Open dropdown
    const filterBtn = screen.getByRole('button', { name: /Filters/i });
    fireEvent.click(filterBtn);

    // Click remove button
    const removeBtn = screen.getByTitle('Remove filter');
    fireEvent.click(removeBtn);

    expect(onChange).toHaveBeenCalledWith([]);
  });

  it('allows clearing all filters', () => {
    const onChange = vi.fn();
    const filters: ActiveFilter[] = [
      { id: 'f-1', field: 'name', op: 'eq', value: 'A' },
      { id: 'f-2', field: 'age', op: 'gt', value: '20' },
    ];
    render(
      <FilterBar
        options={options}
        filters={filters}
        onChange={onChange}
      />,
    );

    const clearBtn = screen.getByRole('button', { name: /Clear all/i });
    fireEvent.click(clearBtn);

    expect(onChange).toHaveBeenCalledWith([]);
  });
});
