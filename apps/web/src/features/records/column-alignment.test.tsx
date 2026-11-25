import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ColumnDef } from '@tanstack/react-table';
import { RecordTable } from './RecordTable';

vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 32,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        start: index * 32,
        size: 32,
        key: index,
      })),
    scrollToIndex: vi.fn(),
  }),
}));

interface RowItem {
  id: string;
  name: string;
  email: string;
}

const columns: ColumnDef<RowItem, unknown>[] = [
  {
    id: 'name',
    accessorKey: 'name',
    header: 'Name',
    size: 180,
    cell: (info) => info.getValue(),
  },
  {
    id: 'email',
    accessorKey: 'email',
    header: 'Email',
    size: 240,
    cell: (info) => info.getValue(),
  },
];

const rows: RowItem[] = [
  { id: '1', name: 'Alice', email: 'alice@acme.com' },
];

describe('RecordTable header and body column alignment', () => {
  it('synchronizes flex row layout, table minWidth, and exact header/body column widths', () => {
    const { container } = render(
      <RecordTable
        data={rows}
        columns={columns}
        totalCount={1}
        isLoading={false}
        isFetchingNextPage={false}
        onFetchNextPage={vi.fn()}
      />,
    );

    const table = container.querySelector('table');
    expect(table).toHaveStyle({ minWidth: `${40 + 180 + 240}px` });

    const headerRow = container.querySelector('thead tr');
    const bodyRow = container.querySelector('tbody tr');
    expect(headerRow).toHaveClass('flex');
    expect(bodyRow).toHaveClass('flex');

    const headers = screen.getAllByRole('columnheader');
    const cells = container.querySelectorAll('tbody tr td');

    expect(headers).toHaveLength(3);
    expect(cells).toHaveLength(3);

    // Selection column
    expect(headers[0]).toHaveClass('w-10', 'shrink-0');
    expect(cells[0]).toHaveClass('w-10', 'shrink-0');

    // Data columns: exact synchronized widths in both header and body
    expect(headers[1]).toHaveStyle({ width: '180px', minWidth: '180px' });
    expect(cells[1]).toHaveStyle({ width: '180px', minWidth: '180px' });
    expect(headers[1]).toHaveClass('shrink-0');
    expect(cells[1]).toHaveClass('shrink-0');

    expect(headers[2]).toHaveStyle({ width: '240px', minWidth: '240px' });
    expect(cells[2]).toHaveStyle({ width: '240px', minWidth: '240px' });
    expect(headers[2]).toHaveClass('shrink-0');
    expect(cells[2]).toHaveClass('shrink-0');
  });

  it('recalculates table minWidth and keeps header/body widths matched when columns change', () => {
    const narrowedColumns = [columns[0]!];
    const { container } = render(
      <RecordTable
        data={rows}
        columns={narrowedColumns}
        totalCount={1}
        isLoading={false}
        isFetchingNextPage={false}
        onFetchNextPage={vi.fn()}
      />,
    );

    const table = container.querySelector('table');
    expect(table).toHaveStyle({ minWidth: `${40 + 180}px` });

    const headers = screen.getAllByRole('columnheader');
    const cells = container.querySelectorAll('tbody tr td');
    expect(headers).toHaveLength(2);
    expect(cells).toHaveLength(2);
    expect(headers[1]).toHaveStyle({ width: '180px', minWidth: '180px' });
    expect(cells[1]).toHaveStyle({ width: '180px', minWidth: '180px' });
  });
});
