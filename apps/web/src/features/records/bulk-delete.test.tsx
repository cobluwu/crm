import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ColumnDef } from '@tanstack/react-table';
import { RecordTable } from './RecordTable';

interface TestItem {
  id: string;
  name: string;
}

const mockColumns: ColumnDef<TestItem, unknown>[] = [
  {
    accessorKey: 'name',
    header: 'Name',
    cell: (info) => info.getValue(),
  },
];

const mockData: TestItem[] = [
  { id: 'item-1', name: 'Item One' },
  { id: 'item-2', name: 'Item Two' },
  { id: 'item-3', name: 'Item Three' },
];

describe('RecordTable Bulk Delete & Selection', () => {
  it('selects all loaded rows when select all is clicked and shows count banner', () => {
    render(
      <RecordTable
        data={mockData}
        columns={mockColumns}
        totalCount={3}
        isLoading={false}
        isFetchingNextPage={false}
        onFetchNextPage={vi.fn()}
      />,
    );

    const selectAllBtn = screen.getByTitle('Toggle select all on this page');
    fireEvent.click(selectAllBtn);

    expect(screen.getByText('3 selected on this page')).toBeInTheDocument();
  });

  it('caps select-all at 100 rows if more than 100 rows are present', () => {
    const largeData: TestItem[] = Array.from({ length: 120 }, (_, i) => ({
      id: `item-${i}`,
      name: `Item ${i}`,
    }));

    render(
      <RecordTable
        data={largeData}
        columns={mockColumns}
        totalCount={120}
        isLoading={false}
        isFetchingNextPage={false}
        onFetchNextPage={vi.fn()}
      />,
    );

    const selectAllBtn = screen.getByTitle('Toggle select all on this page');
    fireEvent.click(selectAllBtn);

    expect(screen.getByText('100 selected on this page')).toBeInTheDocument();
  });

  it('opens confirmation dialog on "Delete selected" with record count and triggers onBulkDelete', async () => {
    const onBulkDelete = vi.fn().mockResolvedValue(undefined);

    render(
      <RecordTable
        data={mockData}
        columns={mockColumns}
        totalCount={3}
        isLoading={false}
        isFetchingNextPage={false}
        onFetchNextPage={vi.fn()}
        onBulkDelete={onBulkDelete}
      />,
    );

    // Select all loaded rows
    const selectAllBtn = screen.getByTitle('Toggle select all on this page');
    fireEvent.click(selectAllBtn);

    const deleteBtn = screen.getByRole('button', { name: /Delete selected/i });
    fireEvent.click(deleteBtn);

    // Confirm dialog description contains count
    expect(
      screen.getByText(/Are you sure you want to delete 3 selected records\?/i),
    ).toBeInTheDocument();

    // Confirm button in dialog
    const confirmBtn = screen.getByRole('button', { name: 'Delete 3 Records' });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(onBulkDelete).toHaveBeenCalledWith(['item-1', 'item-2', 'item-3']);
    });
  });

  it('clears selection when Deselect is clicked', () => {
    render(
      <RecordTable
        data={mockData}
        columns={mockColumns}
        totalCount={3}
        isLoading={false}
        isFetchingNextPage={false}
        onFetchNextPage={vi.fn()}
      />,
    );

    const selectAllBtn = screen.getByTitle('Toggle select all on this page');
    fireEvent.click(selectAllBtn);
    expect(screen.getByText('3 selected on this page')).toBeInTheDocument();

    const deselectBtn = screen.getByRole('button', { name: /Deselect/i });
    fireEvent.click(deselectBtn);

    expect(screen.queryByText(/selected on this page/)).not.toBeInTheDocument();
  });
});
