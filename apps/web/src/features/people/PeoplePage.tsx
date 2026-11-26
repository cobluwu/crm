import React, { useState, useMemo } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ColumnDef } from '@tanstack/react-table';
import { Users, Plus, Search } from 'lucide-react';
import { useActiveWorkspace } from '../workspaces/workspace-context';
import { useFieldDefinitions } from '../fields/use-field-definitions';
import { RecordTable } from '../records/RecordTable';
import { FilterBar } from '../records/FilterBar';
import { ColumnVisibilityDropdown, ColumnItem } from '../records/ColumnVisibilityDropdown';
import { InlineCell } from '../records/InlineCell';
import { FilterOption, ActiveFilter } from '../records/filter-helpers';
import { useRecordMutations } from '../records/use-record-mutations';
import { CreatePersonDialog } from './CreatePersonDialog';
import { SavedViewsBar } from '../saved-views/SavedViewsBar';
import { useSavedViewController } from '../saved-views/use-saved-view-controller';
import { api, apiEndpoints } from '../../lib/api-client';
import { PersonResponse, PaginatedResponse } from '@crm/shared';
import { Button } from '../../components/ui/button';
import { EmptyState } from '../../components/ui/empty-state';
import { Skeleton } from '../../components/ui/skeleton';

const PERSON_COL_TO_SORT: Record<string, string> = {
  firstName: 'first_name',
  lastName: 'last_name',
  email: 'email',
  phone: 'phone',
  jobTitle: 'job_title',
  city: 'city',
  createdAt: 'created_at',
};

const PERSON_SORT_TO_COL: Record<string, string> = {
  first_name: 'firstName',
  last_name: 'lastName',
  email: 'email',
  phone: 'phone',
  job_title: 'jobTitle',
  city: 'city',
  created_at: 'createdAt',
};

export function PeoplePage() {
  const { workspace } = useActiveWorkspace();

  // Search, sort, filters
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sortBy, setSortBy] = useState('created_at');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [filters, setFilters] = useState<ActiveFilter[]>([]);
  const [columnVisibility, setColumnVisibility] = useState<Record<string, boolean>>({});
  const [createOpen, setCreateOpen] = useState(false);

  // Debounce search input
  React.useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Fetch custom field definitions
  const { data: fieldDefs = [], isLoading: fieldsLoading } = useFieldDefinitions(
    workspace.id,
    'person',
  );
  const activeCustomDefs = useMemo(() => fieldDefs.filter((d) => !d.archivedAt), [fieldDefs]);

  // Stable Query Key per Requirement 2
  const listQueryKey = useMemo(
    () => [
      'workspace',
      workspace.id,
      'people',
      {
        search: debouncedSearch,
        sortBy,
        sortOrder,
        filters: filters.map((f) => ({ field: f.field, op: f.op, value: f.value })),
      },
    ],
    [workspace.id, debouncedSearch, sortBy, sortOrder, filters],
  );

  // Mutations with optimistic updates and selective rollback
  const { patchField, bulkDelete, isBulkDeleting } = useRecordMutations({
    workspaceId: workspace.id,
    objectType: 'people',
    listQueryKey,
  });

  // Infinite query fetching paginated records
  const {
    data,
    isLoading,
    isError,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery<PaginatedResponse<PersonResponse>>({
    queryKey: listQueryKey,
    queryFn: async ({ pageParam = 0 }) => {
      const params = new URLSearchParams();
      params.set('limit', '50');
      params.set('offset', String(pageParam));
      params.set('sort_by', sortBy);
      params.set('sort_order', sortOrder);

      if (debouncedSearch) {
        params.set('search', debouncedSearch);
      }

      if (filters.length > 0) {
        const serializableFilters = filters.map((f) => ({
          field: f.field,
          op: f.op,
          value: f.value,
        }));
        params.set('filters', JSON.stringify(serializableFilters));
      }

      return api.get<PaginatedResponse<PersonResponse>>(
        apiEndpoints.people.list(workspace.id, params.toString()),
      );
    },
    initialPageParam: 0,
    getNextPageParam: (lastPage) => {
      const nextOffset = lastPage.offset + lastPage.limit;
      return nextOffset < lastPage.total ? nextOffset : undefined;
    },
    enabled: Boolean(workspace.id),
  });

  // Flattened data
  const flatPeople = useMemo(
    () => (data ? data.pages.flatMap((page) => page.data) : []),
    [data],
  );
  const totalCount = data?.pages[0]?.total ?? 0;

  // Filter options
  const filterOptions: FilterOption[] = useMemo(() => {
    const coreOptions: FilterOption[] = [
      { field: 'first_name', label: 'First Name', type: 'text' },
      { field: 'last_name', label: 'Last Name', type: 'text' },
      { field: 'email', label: 'Email', type: 'email' },
      { field: 'phone', label: 'Phone', type: 'phone' },
      { field: 'job_title', label: 'Job Title', type: 'text' },
      { field: 'city', label: 'City', type: 'text' },
      { field: 'created_at', label: 'Created At', type: 'date' },
    ];

    const customOpts: FilterOption[] = activeCustomDefs.map((d) => ({
      field: d.key,
      label: d.label,
      type: d.type,
      isCustom: true,
      options: Array.isArray(d.options) ? (d.options as string[]) : undefined,
    }));

    return [...coreOptions, ...customOpts];
  }, [activeCustomDefs]);

  // Column visibility options
  const allColumnsForDropdown: ColumnItem[] = useMemo(() => {
    const coreCols: ColumnItem[] = [
      { id: 'firstName', label: 'First Name' },
      { id: 'lastName', label: 'Last Name' },
      { id: 'email', label: 'Email' },
      { id: 'company', label: 'Company' },
      { id: 'phone', label: 'Phone' },
      { id: 'jobTitle', label: 'Job Title' },
      { id: 'city', label: 'City' },
      { id: 'createdAt', label: 'Created At' },
    ];
    const customCols: ColumnItem[] = activeCustomDefs.map((d) => ({
      id: `cf_${d.key}`,
      label: d.label,
      isCustom: true,
    }));
    return [...coreCols, ...customCols];
  }, [activeCustomDefs]);

  // React Table Column definitions
  const columns = useMemo<ColumnDef<PersonResponse, unknown>[]>(() => {
    const cols: ColumnDef<PersonResponse, unknown>[] = [
      {
        id: 'firstName',
        accessorKey: 'firstName',
        header: 'First Name',
        size: 150,
        enableSorting: true,
        cell: ({ row }) => {
          const person = row.original;
          return (
            <div className="flex items-center justify-between w-full h-full px-2">
              <Link
                to={`/w/${workspace.slug}/people/${person.id}`}
                className="font-medium text-content hover:text-accent hover:underline truncate"
              >
                {person.firstName}
              </Link>
            </div>
          );
        },
      },
      {
        id: 'lastName',
        accessorKey: 'lastName',
        header: 'Last Name',
        size: 140,
        enableSorting: true,
        cell: ({ row }) => (
          <InlineCell
            value={row.original.lastName}
            fieldType="text"
            onSave={(val) =>
              patchField({
                recordId: row.original.id,
                fieldKey: 'last_name',
                newValue: val,
              })
            }
          />
        ),
      },
      {
        id: 'email',
        accessorKey: 'email',
        header: 'Email',
        size: 200,
        enableSorting: true,
        cell: ({ row }) => (
          <InlineCell
            value={row.original.email}
            fieldType="email"
            onSave={(val) =>
              patchField({
                recordId: row.original.id,
                fieldKey: 'email',
                newValue: val,
              })
            }
          />
        ),
      },
      {
        id: 'company',
        header: 'Company',
        size: 170,
        enableSorting: false,
        cell: ({ row }) => {
          const person = row.original;
          return (
            <div className="h-full w-full flex items-center px-2 text-xs truncate">
              {person.company ? (
                <Link
                  to={`/w/${workspace.slug}/companies/${person.company.id}`}
                  className="text-content hover:text-accent hover:underline truncate font-medium"
                >
                  {person.company.name}
                </Link>
              ) : (
                <span className="text-content-faint select-none">—</span>
              )}
            </div>
          );
        },
      },
      {
        id: 'phone',
        accessorKey: 'phone',
        header: 'Phone',
        size: 140,
        enableSorting: false,
        cell: ({ row }) => (
          <InlineCell
            value={row.original.phone}
            fieldType="phone"
            onSave={(val) =>
              patchField({
                recordId: row.original.id,
                fieldKey: 'phone',
                newValue: val,
              })
            }
          />
        ),
      },
      {
        id: 'jobTitle',
        accessorKey: 'jobTitle',
        header: 'Job Title',
        size: 150,
        enableSorting: false,
        cell: ({ row }) => (
          <InlineCell
            value={row.original.jobTitle}
            fieldType="text"
            onSave={(val) =>
              patchField({
                recordId: row.original.id,
                fieldKey: 'job_title',
                newValue: val,
              })
            }
          />
        ),
      },
      {
        id: 'city',
        accessorKey: 'city',
        header: 'City',
        size: 130,
        enableSorting: true,
        cell: ({ row }) => (
          <InlineCell
            value={row.original.city}
            fieldType="text"
            onSave={(val) =>
              patchField({
                recordId: row.original.id,
                fieldKey: 'city',
                newValue: val,
              })
            }
          />
        ),
      },
    ];

    // Dynamic custom field columns
    activeCustomDefs.forEach((def) => {
      cols.push({
        id: `cf_${def.key}`,
        header: def.label,
        size: 140,
        enableSorting: true,
        cell: ({ row }) => {
          const customFields = (row.original.customFields as Record<string, unknown>) || {};
          const val = customFields[def.key];
          return (
            <InlineCell
              value={val}
              fieldType={def.type}
              isCustom
              options={Array.isArray(def.options) ? (def.options as string[]) : undefined}
              onSave={(newVal) =>
                patchField({
                  recordId: row.original.id,
                  fieldKey: def.key,
                  newValue: newVal,
                  isCustom: true,
                })
              }
            />
          );
        },
      });
    });

    // Created At column
    cols.push({
      id: 'createdAt',
      accessorKey: 'createdAt',
      header: 'Created At',
      size: 130,
      enableSorting: true,
      cell: ({ row }) => (
        <InlineCell
          value={row.original.createdAt}
          fieldType="date"
          readOnly
          onSave={async () => {}}
        />
      ),
    });

    // Filter by visibility preference
    return cols.filter((c) => columnVisibility[c.id as string] !== false);
  }, [workspace.slug, activeCustomDefs, columnVisibility, patchField]);

  const savedViewCtrl = useSavedViewController({
    objectType: 'person',
    activeCustomDefs,
    currentState: {
      search: searchInput,
      sortBy,
      sortOrder,
      filters,
      columnVisibility,
    },
    onApplyState: (state) => {
      setSearchInput(state.search);
      setDebouncedSearch(state.search.trim());
      setSortBy(state.sortBy);
      setSortOrder(state.sortOrder);
      setFilters(state.filters);
      setColumnVisibility(state.columnVisibility);
    },
    onResetDefault: () => {
      setSearchInput('');
      setDebouncedSearch('');
      setSortBy('created_at');
      setSortOrder('desc');
      setFilters([]);
      setColumnVisibility({});
    },
  });

  return (
    <div className="flex flex-col h-[calc(100vh-3.5rem)] space-y-3 pb-2">
      {/* Action Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2">
          <h1 className="text-lg font-semibold text-content">People</h1>
          <span className="rounded bg-surface-muted px-2 py-0.5 text-xs font-medium text-content-muted">
            {totalCount}
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Debounced Search Box */}
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-content-muted" />
            <input
              type="text"
              placeholder="Search people..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="h-8 w-48 rounded border border-stroke bg-surface pl-8 pr-2.5 text-xs text-content placeholder:text-content-faint outline-none focus:border-accent focus:w-60 transition-all"
            />
          </div>

          {/* Dynamic Filter Bar */}
          <FilterBar
            options={filterOptions}
            filters={filters}
            onChange={setFilters}
          />

          {/* Column Visibility */}
          <ColumnVisibilityDropdown
            workspaceId={workspace.id}
            objectType="people"
            columns={allColumnsForDropdown}
            visibility={columnVisibility}
            onChange={setColumnVisibility}
          />

          {/* Create Action */}
          <Button size="sm" onClick={() => setCreateOpen(true)} className="h-8 gap-1.5 shrink-0">
            <Plus className="h-3.5 w-3.5" />
            <span>New person</span>
          </Button>
        </div>
      </div>

      <SavedViewsBar
        objectType="person"
        views={savedViewCtrl.views}
        activeViewId={savedViewCtrl.activeViewId}
        isDirty={savedViewCtrl.isDirty}
        isLoading={savedViewCtrl.isLoading}
        isError={savedViewCtrl.isError}
        staleBanner={savedViewCtrl.staleBanner}
        warnings={savedViewCtrl.warnings}
        currentUserId={savedViewCtrl.currentUserId}
        canManageWorkspaceViews={savedViewCtrl.canManageWorkspaceViews}
        isSaving={savedViewCtrl.isSaving}
        isDeleting={savedViewCtrl.isDeleting}
        onSelectView={savedViewCtrl.handleSelectView}
        onRetryLoad={savedViewCtrl.handleRetryLoad}
        onRefreshViews={savedViewCtrl.handleRefreshViews}
        onCreateView={savedViewCtrl.handleCreateView}
        onUpdateActiveView={savedViewCtrl.handleUpdateActiveView}
        onDeleteActiveView={savedViewCtrl.handleDeleteActiveView}
      />

      {/* Main Table Area */}
      <div className="flex-1 min-h-0">
        {isLoading || fieldsLoading ? (
          <div className="flex flex-col space-y-2 p-4">
            <Skeleton className="h-8 w-full rounded" />
            <Skeleton className="h-8 w-full rounded" />
            <Skeleton className="h-8 w-full rounded" />
            <Skeleton className="h-8 w-full rounded" />
          </div>
        ) : isError ? (
          <div className="p-8 text-center text-xs text-danger">
            Failed to load contacts. Please refresh or try again shortly.
          </div>
        ) : (
          <RecordTable
            data={flatPeople}
            columns={columns}
            totalCount={totalCount}
            isLoading={isLoading}
            isFetchingNextPage={isFetchingNextPage}
            hasNextPage={hasNextPage}
            onFetchNextPage={fetchNextPage}
            sortBy={PERSON_SORT_TO_COL[sortBy] ?? `cf_${sortBy}`}
            sortOrder={sortOrder}
            onSortChange={(field, order) => {
              const backendField = field.startsWith('cf_')
                ? field.substring(3)
                : (PERSON_COL_TO_SORT[field] ?? field);
              setSortBy(backendField);
              setSortOrder(order);
            }}
            onBulkDelete={bulkDelete}
            isDeleting={isBulkDeleting}
            emptyState={
              <EmptyState
                icon={Users}
                title="No people found"
                description={
                  debouncedSearch || filters.length > 0
                    ? 'No people match your current filters or search query.'
                    : 'Get started by creating your first contact in this workspace.'
                }
                actionLabel="Create person"
                onAction={() => setCreateOpen(true)}
              />
            }
          />
        )}
      </div>

      <CreatePersonDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}
