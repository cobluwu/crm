import React, { useEffect, useState } from 'react';
import { AlertCircle, BarChart3, RefreshCw } from 'lucide-react';
import { useActiveWorkspace } from '../workspaces/workspace-context';
import { usePipelines } from '../pipelines/use-pipelines';
import {
  DashboardDatePreset,
  getUtcPresetRange,
  validateCustomDateRange,
} from './dashboard-dates';
import { useDashboardSummary } from './use-dashboard';
import { DashboardKpiCards } from './DashboardKpiCards';
import { DashboardCharts } from './DashboardCharts';
import { Button } from '../../components/ui/button';
import { EmptyState } from '../../components/ui/empty-state';

const PRESET_OPTIONS: ReadonlyArray<{
  id: DashboardDatePreset;
  label: string;
}> = [
  { id: 'this_month', label: 'This Month' },
  { id: 'next_month', label: 'Next Month' },
  { id: 'this_quarter', label: 'This Quarter' },
  { id: 'custom', label: 'Custom' },
];

export function DashboardPage() {
  const { workspace } = useActiveWorkspace();
  const [pipelineId, setPipelineId] = useState<string | null>(null);
  const [preset, setPreset] = useState<DashboardDatePreset>('this_month');

  const initialRange = getUtcPresetRange('this_month');
  const [closeFrom, setCloseFrom] = useState<string>(initialRange.closeFrom);
  const [closeTo, setCloseTo] = useState<string>(initialRange.closeTo);
  const [customFromDraft, setCustomFromDraft] = useState<string>(
    initialRange.closeFrom,
  );
  const [customToDraft, setCustomToDraft] = useState<string>(
    initialRange.closeTo,
  );
  const [customRangeError, setCustomRangeError] = useState<string | null>(null);

  // Reset pipeline filter when switching workspaces
  useEffect(() => {
    setPipelineId(null);
  }, [workspace.id]);

  const pipelinesQuery = usePipelines(workspace.id);
  const activePipelines = pipelinesQuery.data ?? [];

  // Gracefully clear pipelineId if the selected pipeline was deleted/archived
  useEffect(() => {
    if (
      pipelineId &&
      pipelinesQuery.isSuccess &&
      !activePipelines.some((p) => p.id === pipelineId)
    ) {
      setPipelineId(null);
    }
  }, [pipelineId, pipelinesQuery.isSuccess, activePipelines]);

  const summaryQuery = useDashboardSummary({
    workspaceId: workspace.id,
    pipelineId,
    closeFrom,
    closeTo,
  });

  const handlePresetChange = (nextPreset: DashboardDatePreset) => {
    setPreset(nextPreset);
    setCustomRangeError(null);
    if (nextPreset !== 'custom') {
      const range = getUtcPresetRange(nextPreset);
      setCloseFrom(range.closeFrom);
      setCloseTo(range.closeTo);
      setCustomFromDraft(range.closeFrom);
      setCustomToDraft(range.closeTo);
    }
  };

  const handleCustomDateChange = (nextFrom: string, nextTo: string) => {
    setCustomFromDraft(nextFrom);
    setCustomToDraft(nextTo);
    const validation = validateCustomDateRange(nextFrom, nextTo);
    if (!validation.valid) {
      setCustomRangeError(validation.message);
      return;
    }
    setCustomRangeError(null);
    setCloseFrom(nextFrom.trim());
    setCloseTo(nextTo.trim());
  };

  const totalPipelineDeals = (summaryQuery.data?.pipelines ?? []).reduce(
    (sum, p) => sum + p.stages.reduce((sSum, s) => sSum + s.dealCount, 0),
    0,
  );
  const isEmptyWorkspaceDeals =
    summaryQuery.isSuccess &&
    !summaryQuery.isLoading &&
    totalPipelineDeals === 0 &&
    summaryQuery.data.openPipeline.dealCount === 0 &&
    summaryQuery.data.wonRevenue.dealCount === 0;

  return (
    <div className="flex-1 overflow-auto bg-surface-subtle">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 py-5 space-y-5">
        {/* Header & Controls */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-lg font-semibold text-content">
              Sales Dashboard
            </h1>
            <p className="text-xs text-content-muted">
              Active UTC period:{' '}
              <span className="font-medium text-content">
                {closeFrom} – {closeTo} (UTC)
              </span>{' '}
              · Expected Closing &amp; Won Revenue use this period; Open &amp;
              Weighted Pipeline include all open deals.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Pipeline Selector */}
            <div className="flex items-center gap-1.5">
              <label
                htmlFor="dashboard-pipeline-select"
                className="text-xs text-content-muted sr-only"
              >
                Pipeline
              </label>
              <select
                id="dashboard-pipeline-select"
                aria-label="Pipeline filter"
                value={pipelineId ?? ''}
                onChange={(e) =>
                  setPipelineId(e.target.value ? e.target.value : null)
                }
                disabled={pipelinesQuery.isLoading}
                className="h-8 rounded border border-stroke bg-surface px-2.5 text-xs text-content focus:outline-none focus:ring-1 focus:ring-accent"
              >
                <option value="">All pipelines</option>
                {activePipelines.map((pipeline) => (
                  <option key={pipeline.id} value={pipeline.id}>
                    {pipeline.name}
                  </option>
                ))}
              </select>
            </div>

            {/* UTC Date Preset Buttons */}
            <div
              role="group"
              aria-label="Date range presets"
              className="inline-flex rounded border border-stroke bg-surface p-0.5"
            >
              {PRESET_OPTIONS.map((option) => {
                const isActive = preset === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => handlePresetChange(option.id)}
                    aria-pressed={isActive}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                      isActive
                        ? 'bg-accent text-white'
                        : 'text-content-muted hover:text-content hover:bg-surface-hover'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Custom UTC Date Range Inputs */}
        {preset === 'custom' && (
          <div className="rounded-lg border border-stroke bg-surface p-3 flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label
                htmlFor="dashboard-close-from"
                className="text-xs font-medium text-content-muted"
              >
                From (UTC)
              </label>
              <input
                id="dashboard-close-from"
                type="date"
                aria-label="Close from date"
                value={customFromDraft}
                onChange={(e) =>
                  handleCustomDateChange(e.target.value, customToDraft)
                }
                className="h-8 rounded border border-stroke bg-surface px-2 text-xs text-content focus:outline-none focus:ring-1 focus:ring-accent"
              />
            </div>
            <div className="flex items-center gap-2">
              <label
                htmlFor="dashboard-close-to"
                className="text-xs font-medium text-content-muted"
              >
                To (UTC)
              </label>
              <input
                id="dashboard-close-to"
                type="date"
                aria-label="Close to date"
                value={customToDraft}
                onChange={(e) =>
                  handleCustomDateChange(customFromDraft, e.target.value)
                }
                className="h-8 rounded border border-stroke bg-surface px-2 text-xs text-content focus:outline-none focus:ring-1 focus:ring-accent"
              />
            </div>
            {customRangeError && (
              <p
                role="alert"
                className="text-xs text-rose-600 dark:text-rose-400"
              >
                {customRangeError}
              </p>
            )}
          </div>
        )}

        {/* API Error State */}
        {summaryQuery.isError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 p-4 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 text-xs text-rose-800 dark:text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>
                Unable to load dashboard analytics.{' '}
                {summaryQuery.error instanceof Error
                  ? summaryQuery.error.message
                  : 'Please try again.'}
              </span>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void summaryQuery.refetch()}
            >
              <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
              Retry
            </Button>
          </div>
        )}

        {/* KPI Cards */}
        {!summaryQuery.isError && (
          <DashboardKpiCards
            summary={summaryQuery.data}
            isLoading={summaryQuery.isLoading}
          />
        )}

        {/* Empty Workspace State or Pipeline/Stage Analytics */}
        {!summaryQuery.isError && isEmptyWorkspaceDeals ? (
          <div className="rounded-lg border border-stroke bg-surface">
            <EmptyState
              icon={BarChart3}
              title="No deal analytics yet"
              description="Create deals in your pipelines to see open pipeline value, expected closing forecasts, won revenue, and stage breakdowns."
            />
          </div>
        ) : (
          !summaryQuery.isError && (
            <DashboardCharts
              pipelines={summaryQuery.data?.pipelines}
              isLoading={summaryQuery.isLoading}
            />
          )
        )}
      </div>
    </div>
  );
}
