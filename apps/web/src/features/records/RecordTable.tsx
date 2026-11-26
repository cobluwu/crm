import React, { useRef, useState, useEffect, useCallback } from 'react';
import {
  useReactTable,
  getCoreRowModel,
  ColumnDef,
  flexRender,
  RowSelectionState,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowUp, ArrowDown, Trash2, CheckSquare, Square, Loader2 } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';

interface RecordTableProps<TData extends { id: string }> {
  data: TData[];
  columns: ColumnDef<TData, unknown>[];
  totalCount: number;
  isLoading: boolean;
  isFetchingNextPage: boolean;
  hasNextPage?: boolean;
  onFetchNextPage: () => void;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  onSortChange?: (field: string, order: 'asc' | 'desc') => void;
  onBulkDelete?: (ids: string[]) => Promise<unknown>;
  isDeleting?: boolean;
  emptyState?: React.ReactNode;
}

export function RecordTable<TData extends { id: string }>({
  data,
  columns,
  totalCount,
  isLoading,
  isFetchingNextPage,
  hasNextPage,
  onFetchNextPage,
  sortBy,
  sortOrder = 'asc',
  onSortChange,
  onBulkDelete,
  isDeleting,
  emptyState,
}: RecordTableProps<TData>) {
  const tableContainerRef = useRef<HTMLDivElement>(null);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [bulkDialogOpen, setBulkDialogOpen] = useState(false);

  // Grid keyboard focus state (rowIndex, colIndex)
  const [focusedCoord, setFocusedCoord] = useState<{ row: number; col: number }>({
    row: 0,
    col: 1, // Skip checkbox col by default
  });

  const table = useReactTable({
    data,
    columns,
    state: {
      rowSelection,
    },
    enableRowSelection: true,
    onRowSelectionChange: setRowSelection,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.id,
  });

  const rows = table.getRowModel().rows;

  const rowVirtualizer = useVirtualizer({
    count: hasNextPage ? rows.length + 1 : rows.length,
    getScrollElement: () => tableContainerRef.current,
    estimateSize: () => 32, // 32px row height
    overscan: 10,
    initialRect: { width: 1000, height: 600 },
  });

  // Infinite scroll trigger
  useEffect(() => {
    const virtualItems = rowVirtualizer.getVirtualItems();
    if (!virtualItems.length) return;

    const lastItem = virtualItems[virtualItems.length - 1];
    if (
      lastItem &&
      lastItem.index >= rows.length - 1 &&
      hasNextPage &&
      !isFetchingNextPage
    ) {
      onFetchNextPage();
    }
  }, [rowVirtualizer.getVirtualItems(), hasNextPage, isFetchingNextPage, rows.length, onFetchNextPage]);

  // Keep focused row mounted and scrolled into view
  useEffect(() => {
    if (focusedCoord.row >= 0 && focusedCoord.row < rows.length) {
      rowVirtualizer.scrollToIndex(focusedCoord.row, { align: 'auto' });
    }
  }, [focusedCoord.row]);

  // Keyboard navigation for accessible grid (role="grid")
  const handleGridKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const visibleCols = table.getVisibleLeafColumns();
      const numCols = visibleCols.length;
      const numRows = rows.length;

      if (numRows === 0 || numCols === 0) return;

      switch (e.key) {
        case 'ArrowUp':
          e.preventDefault();
          setFocusedCoord((prev) => ({
            ...prev,
            row: Math.max(0, prev.row - 1),
          }));
          break;
        case 'ArrowDown':
          e.preventDefault();
          setFocusedCoord((prev) => ({
            ...prev,
            row: Math.min(numRows - 1, prev.row + 1),
          }));
          break;
        case 'ArrowLeft':
          e.preventDefault();
          setFocusedCoord((prev) => ({
            ...prev,
            col: Math.max(0, prev.col - 1),
          }));
          break;
        case 'ArrowRight':
          e.preventDefault();
          setFocusedCoord((prev) => ({
            ...prev,
            col: Math.min(numCols - 1, prev.col + 1),
          }));
          break;
        default:
          break;
      }
    },
    [rows.length, table],
  );

  const selectedIds = Object.keys(rowSelection).filter((id) => rowSelection[id]);
  const isAllLoadedSelected =
    rows.length > 0 && rows.every((r) => rowSelection[r.id]);

  const handleToggleSelectAll = () => {
    if (isAllLoadedSelected) {
      setRowSelection({});
    } else {
      const nextSelection: RowSelectionState = {};
      // Cap selection at 100 max per requirement
      const rowsToSelect = rows.slice(0, 100);
      rowsToSelect.forEach((r) => {
        nextSelection[r.id] = true;
      });
      setRowSelection(nextSelection);
    }
  };

  const handleConfirmBulkDelete = async () => {
    if (!onBulkDelete || selectedIds.length === 0) return;
    try {
      await onBulkDelete(selectedIds);
      setRowSelection({});
      setBulkDialogOpen(false);
    } catch {
      // Error handled via toast
    }
  };

  const visibleColumns = table.getVisibleLeafColumns();
  const totalTableWidth =
    40 + visibleColumns.reduce((sum, col) => sum + col.getSize(), 0);

  return (
    <div className="relative flex flex-col h-full w-full rounded border border-stroke bg-surface overflow-hidden">
      {/* Floating Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="absolute top-2 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 rounded-md border border-stroke bg-surface-subtle px-3 py-1.5 shadow-modal animate-in fade-in-0 duration-100 text-xs">
          <span className="font-medium text-content">
            {selectedIds.length} selected on this page
          </span>
          <Button
            size="sm"
            variant="danger"
            onClick={() => setBulkDialogOpen(true)}
            disabled={isDeleting}
            className="h-7 text-xs gap-1.5"
          >
            {isDeleting ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Trash2 className="h-3 w-3" />
            )}
            <span>Delete selected</span>
          </Button>
          <button
            onClick={() => setRowSelection({})}
            className="text-xs text-content-faint hover:text-content px-1"
          >
            Deselect
          </button>
        </div>
      )}

      {/* Grid Container */}
      <div
        ref={tableContainerRef}
        role="grid"
        aria-rowcount={totalCount}
        aria-colcount={visibleColumns.length}
        tabIndex={0}
        onKeyDown={handleGridKeyDown}
        className="flex-1 overflow-auto outline-none"
      >
        <table
          style={{ width: '100%', minWidth: `${totalTableWidth}px` }}
          className="border-collapse text-[13px] text-content"
        >
          {/* Header Row */}
          <thead
            role="rowgroup"
            className="sticky top-0 z-20 block w-full bg-surface-subtle border-b border-stroke select-none"
          >
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id} role="row" className="flex h-8 w-full">
                {/* Selection column header */}
                <th
                  role="columnheader"
                  className="w-10 shrink-0 flex items-center justify-center border-r border-stroke/40"
                >
                  <button
                    type="button"
                    onClick={handleToggleSelectAll}
                    title="Toggle select all on this page"
                    className="p-1 text-content-faint hover:text-content"
                  >
                    {isAllLoadedSelected ? (
                      <CheckSquare className="h-3.5 w-3.5 text-accent" />
                    ) : (
                      <Square className="h-3.5 w-3.5" />
                    )}
                  </button>
                </th>

                {headerGroup.headers.map((header) => {
                  const canSort = header.column.getCanSort();
                  const isSorted = sortBy === header.column.id;
                  const colWidth = header.getSize();

                  return (
                    <th
                      key={header.id}
                      role="columnheader"
                      style={{ width: `${colWidth}px`, minWidth: `${colWidth}px` }}
                      onClick={() => {
                        if (canSort && onSortChange) {
                          const nextOrder =
                            isSorted && sortOrder === 'asc' ? 'desc' : 'asc';
                          onSortChange(header.column.id, nextOrder);
                        }
                      }}
                      className={`h-8 px-2 flex items-center text-left font-medium text-xs text-content-muted border-r border-stroke/40 truncate shrink-0 ${
                        canSort ? 'cursor-pointer hover:bg-surface-hover hover:text-content' : ''
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1">
                        <span className="truncate">
                          {flexRender(header.column.columnDef.header, header.getContext())}
                        </span>
                        {isSorted && (
                          sortOrder === 'asc' ? (
                            <ArrowUp className="h-3 w-3 text-accent shrink-0" />
                          ) : (
                            <ArrowDown className="h-3 w-3 text-accent shrink-0" />
                          )
                        )}
                      </div>
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>

          {/* Virtualized Body */}
          <tbody
            role="rowgroup"
            className="block w-full"
            style={{
              height: `${rowVirtualizer.getTotalSize()}px`,
              position: 'relative',
            }}
          >
            {rows.length === 0 && !isLoading ? (
              <tr>
                <td colSpan={visibleColumns.length + 1} className="p-8 text-center">
                  {emptyState || (
                    <div className="text-xs text-content-muted">No records found.</div>
                  )}
                </td>
              </tr>
            ) : (
              (rowVirtualizer.getVirtualItems().length > 0
                ? rowVirtualizer.getVirtualItems()
                : rows.slice(0, 50).map((_, index) => ({
                    index,
                    size: 32,
                    start: index * 32,
                  }))
              ).map((virtualRow) => {
                const isLoaderRow = virtualRow.index > rows.length - 1;
                const row = rows[virtualRow.index];

                if (isLoaderRow || !row) {
                  return (
                    <tr
                      key={`loader-${virtualRow.index}`}
                      role="row"
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        height: `${virtualRow.size}px`,
                        transform: `translateY(${virtualRow.start}px)`,
                      }}
                      className="flex items-center justify-center border-b border-stroke/40 bg-surface text-xs text-content-muted"
                    >
                      <td colSpan={visibleColumns.length + 1} className="py-2 flex items-center justify-center gap-1.5">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                        <span>Loading more records...</span>
                      </td>
                    </tr>
                  );
                }

                const isSelected = row.getIsSelected();
                const isRowFocused = focusedCoord.row === virtualRow.index;

                return (
                  <tr
                    key={row.id}
                    role="row"
                    aria-selected={isSelected}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: `${virtualRow.size}px`,
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                    className={`h-8 flex border-b border-stroke/40 transition-colors ${
                      isSelected
                        ? 'bg-accent/5'
                        : isRowFocused
                        ? 'bg-surface-hover'
                        : 'bg-surface hover:bg-surface-hover/60'
                    }`}
                  >
                    {/* Checkbox cell */}
                    <td
                      role="gridcell"
                      className="w-10 flex items-center justify-center border-r border-stroke/40 shrink-0"
                    >
                      <button
                        type="button"
                        onClick={() => row.toggleSelected()}
                        className="p-1 text-content-faint hover:text-content"
                      >
                        {isSelected ? (
                          <CheckSquare className="h-3.5 w-3.5 text-accent" />
                        ) : (
                          <Square className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </td>

                    {/* Data cells */}
                    {row.getVisibleCells().map((cell, colIdx) => {
                      const isCellFocused =
                        isRowFocused && focusedCoord.col === colIdx + 1;

                      const colWidth = cell.column.getSize();
                      return (
                        <td
                          key={cell.id}
                          style={{ width: `${colWidth}px`, minWidth: `${colWidth}px` }}
                          className="h-8 border-r border-stroke/40 p-0 overflow-hidden shrink-0"
                          onClick={() => setFocusedCoord({ row: virtualRow.index, col: colIdx + 1 })}
                        >
                          {flexRender(cell.column.columnDef.cell, {
                            ...cell.getContext(),
                            isFocused: isCellFocused,
                            onFocus: () => setFocusedCoord({ row: virtualRow.index, col: colIdx + 1 }),
                          })}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Confirmation Dialog for Bulk Delete */}
      <ConfirmDialog
        open={bulkDialogOpen}
        onOpenChange={setBulkDialogOpen}
        title="Delete Selected Records"
        description={`Are you sure you want to delete ${selectedIds.length} selected record${
          selectedIds.length === 1 ? '' : 's'
        }? This will soft-delete them from this workspace.`}
        confirmLabel={`Delete ${selectedIds.length} Record${selectedIds.length === 1 ? '' : 's'}`}
        variant="danger"
        onConfirm={handleConfirmBulkDelete}
      />
    </div>
  );
}
