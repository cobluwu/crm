import React, { useState, useMemo } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ColumnDef } from '@tanstack/react-table';
import { Building2, Plus, Search, Users } from 'lucide-react';
import { useActiveWorkspace } from '../workspaces/workspace-context';
import { useFieldDefinitions } from '../fields/use-field-definitions';
import { RecordTable } from '../records/RecordTable';
import { FilterBar } from '../records/FilterBar';
import { ColumnVisibilityDropdown, ColumnItem } from '../records/ColumnVisibilityDropdown';
import { InlineCell } from '../records/InlineCell';
import { FilterOption, ActiveFilter } from '../records/filter-helpers';
import { useRecordMutations } from '../records/use-record-mutations';
import { CreateCompanyDialog } from './CreateCompanyDialog';
import { SavedViewsBar } from '../saved-views/SavedViewsBar';
import { useSavedViewController } from '../saved-views/use-saved-view-controller';
import { api, apiEndpoints } from '../../lib/api-client';
import { CompanyResponse, PaginatedResponse } from '@crm/shared';
import { Button } from '../../components/ui/button';
import { EmptyState } from '../../components/ui/empty-state';
import { Skeleton } from '../../components/ui/skeleton';

const COMPANY_COL_TO_SORT: Record<string, string> = {
  name: 'name',
  domain: 'domain',
  industry: 'industry',
  employees: 'employees',
  city: 'city',
  country: 'country',
  createdAt: 'created_at',
};

const COMPANY_SORT_TO_COL: Record<string, string> = {
  name: 'name',
  domain: 'domain',
  industry: 'industry',
  employees: 'employees',
  city: 'city',
  country: 'country',
  created_at: 'createdAt',
};

export function CompaniesPage() {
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

  // Fetch custom field definitions for companies
  const { data: fieldDefs = [], isLoading: fieldsLoading } = useFieldDefinitions(
    workspace.id,
    'company',
  );
  const activeCustomDefs = useMemo(() => fieldDefs.filter((d) => !d.archivedAt), [fieldDefs]);

  // Stable Query Key per Requirement 2
  const listQueryKey = useMemo(
    () => [
      'workspace',
      workspace.id,
      'companies',
      {
        search: debouncedSearch,
        sortBy,
        sortOrder,
        filters: filters.map((f) => ({ field: f.field, op: f.op, value: f.value })),
      },
    ],
    [workspace.id, debouncedSearch, sortBy, sortOrder, filters],
  );

  // Mutations with optimistic updates
  const { patchField, bulkDelete, isBulkDeleting } = useRecordMutations({
    workspaceId: workspace.id,
    objectType: 'companies',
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
  } = useInfiniteQuery<PaginatedResponse<CompanyResponse>>({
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

      return api.get<PaginatedResponse<CompanyResponse>>(
        apiEndpoints.companies.list(workspace.id, params.toString()),
      );
    },
    initialPageParam: 0,
    getNextPageParam: (lastPage) => {
      const nextOffset = lastPage.offset + lastPage.limit;
      return nextOffset < lastPage.total ? nextOffset : undefined;
    },
    enabled: Boolean(workspace.id),
  });

  const flatCompanies = useMemo(
    () => (data ? data.pages.flatMap((page) => page.data) : []),
    [data],
  );
  const totalCount = data?.pages[0]?.total ?? 0;

  // Filter options
  const filterOptions: FilterOption[] = useMemo(() => {
    const coreOptions: FilterOption[] = [
      { field: 'name', label: 'Company Name', type: 'text' },
      { field: 'domain', label: 'Domain', type: 'text' },
      { field: 'industry', label: 'Industry', type: 'text' },
      { field: 'employees', label: 'Employees', type: 'number' },
      { field: 'city', label: 'City', type: 'text' },
      { field: 'country', label: 'Country', type: 'text' },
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

  // Columns for dropdown
  const allColumnsForDropdown: ColumnItem[] = useMemo(() => {
    const coreCols: ColumnItem[] = [
      { id: 'name', label: 'Company Name' },
      { id: 'domain', label: 'Domain' },
      { id: 'industry', label: 'Industry' },
      { id: 'employees', label: 'Employees' },
      { id: 'city', label: 'City' },
      { id: 'country', label: 'Country' },
      { id: 'peopleCount', label: 'People' },
      { id: 'createdAt', label: 'Created At' },
    ];
    const customCols: ColumnItem[] = activeCustomDefs.map((d) => ({
      id: `cf_${d.key}`,
      label: d.label,
      isCustom: true,
    }));
    return [...coreCols, ...customCols];
  }, [activeCustomDefs]);

  // React Table Columns
  const columns = useMemo<ColumnDef<CompanyResponse, unknown>[]>(() => {
    const cols: ColumnDef<CompanyResponse, unknown>[] = [
      {
        id: 'name',
        accessorKey: 'name',
        header: 'Company Name',
        size: 180,
        enableSorting: true,
        cell: ({ row }) => {
          const comp = row.original;
          return (
            <div className="flex items-center justify-between w-full h-full px-2">
              <Link
                to={`/w/${workspace.slug}/companies/${comp.id}`}
                className="font-medium text-content hover:text-accent hover:underline truncate"
              >
                {comp.name}
              </Link>
            </div>
          );
        },
      },
      {
        id: 'domain',
        accessorKey: 'domain',
        header: 'Domain',
        size: 160,
        enableSorting: true,
        cell: ({ row }) => (
          <InlineCell
            value={row.original.domain}
            fieldType="text"
            onSave={(val) =>
              patchField({
                recordId: row.original.id,
                fieldKey: 'domain',
                newValue: val,
              })
            }
          />
        ),
      },
      {
        id: 'industry',
        accessorKey: 'industry',
        header: 'Industry',
        size: 140,
        enableSorting: true,
        cell: ({ row }) => (
          <InlineCell
            value={row.original.industry}
            fieldType="text"
            onSave={(val) =>
              patchField({
                recordId: row.original.id,
                fieldKey: 'industry',
                newValue: val,
              })
            }
          />
        ),
      },
      {
        id: 'employees',
        accessorKey: 'employees',
        header: 'Employees',
        size: 110,
        enableSorting: true,
        cell: ({ row }) => (
          <InlineCell
            value={row.original.employees}
            fieldType="number"
            onSave={(val) =>
              patchField({
                recordId: row.original.id,
                fieldKey: 'employees',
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
      {
        id: 'country',
        accessorKey: 'country',
        header: 'Country',
        size: 130,
        enableSorting: true,
        cell: ({ row }) => (
          <InlineCell
            value={row.original.country}
            fieldType="text"
            onSave={(val) =>
              patchField({
                recordId: row.original.id,
                fieldKey: 'country',
                newValue: val,
              })
            }
          />
        ),
      },
      {
        id: 'peopleCount',
        accessorKey: 'peopleCount',
        header: 'People',
        size: 90,
        enableSorting: false,
        cell: ({ row }) => {
          const count = row.original.peopleCount ?? 0;
          return (
            <div className="flex items-center gap-1 px-2 text-xs text-content-muted">
              <Users className="h-3 w-3 text-content-faint" />
              <span>{count}</span>
            </div>
          );
        },
      },
    ];

    // Dynamic custom fields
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

    // Created At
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

    return cols.filter((c) => columnVisibility[c.id as string] !== false);
  }, [workspace.slug, activeCustomDefs, columnVisibility, patchField]);

  const savedViewCtrl = useSavedViewController({
    objectType: 'company',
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
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2">
          <h1 className="text-lg font-semibold text-content">Companies</h1>
          <span className="rounded bg-surface-muted px-2 py-0.5 text-xs font-medium text-content-muted">
            {totalCount}
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Search Box */}
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-content-muted" />
            <input
              type="text"
              placeholder="Search companies..."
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
            objectType="companies"
            columns={allColumnsForDropdown}
            visibility={columnVisibility}
            onChange={setColumnVisibility}
          />

          {/* Create Button */}
          <Button size="sm" onClick={() => setCreateOpen(true)} className="h-8 gap-1.5 shrink-0">
            <Plus className="h-3.5 w-3.5" />
            <span>New company</span>
          </Button>
        </div>
      </div>

      <SavedViewsBar
        objectType="company"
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
            Failed to load companies. Please refresh or try again shortly.
          </div>
        ) : (
          <RecordTable
            data={flatCompanies}
            columns={columns}
            totalCount={totalCount}
            isLoading={isLoading}
            isFetchingNextPage={isFetchingNextPage}
            hasNextPage={hasNextPage}
            onFetchNextPage={fetchNextPage}
            sortBy={COMPANY_SORT_TO_COL[sortBy] ?? `cf_${sortBy}`}
            sortOrder={sortOrder}
            onSortChange={(field, order) => {
              const backendField = field.startsWith('cf_')
                ? field.substring(3)
                : (COMPANY_COL_TO_SORT[field] ?? field);
              setSortBy(backendField);
              setSortOrder(order);
            }}
            onBulkDelete={bulkDelete}
            isDeleting={isBulkDeleting}
            emptyState={
              <EmptyState
                icon={Building2}
                title="No companies found"
                description={
                  debouncedSearch || filters.length > 0
                    ? 'No companies match your current filters or search query.'
                    : 'Get started by creating your first company in this workspace.'
                }
                actionLabel="Create company"
                onAction={() => setCreateOpen(true)}
              />
            }
          />
        )}
      </div>

      <CreateCompanyDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}
