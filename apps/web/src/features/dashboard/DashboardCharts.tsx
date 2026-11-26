import React, { useEffect, useMemo, useState } from 'react';
import { DashboardPipelineSummary, PipelineStageType } from '@crm/shared';
import { formatDealCurrency } from '../deals/deal-formatters';
import { Skeleton } from '../../components/ui/skeleton';

interface DashboardChartsProps {
  pipelines: DashboardPipelineSummary[] | undefined;
  isLoading: boolean;
}

const STAGE_TYPE_BAR_CLASS: Record<PipelineStageType, string> = {
  open: 'bg-accent',
  won: 'bg-emerald-500 dark:bg-emerald-400',
  lost: 'bg-rose-400 dark:bg-rose-500',
};

const STAGE_TYPE_BADGE_CLASS: Record<PipelineStageType, string> = {
  open: 'bg-surface-muted text-content-muted',
  won: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  lost: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
};

/**
 * Converts a non-negative decimal string to a scaled BigInt (4 decimal places)
 * for exact bar-width percentage calculations without floating-point parsing.
 */
function decimalToScaledBigInt(raw: string): bigint {
  const cleaned = raw.trim();
  const [intPartRaw = '0', fracPartRaw = ''] = cleaned.split('.');
  const intDigits = intPartRaw.replace(/\D/g, '') || '0';
  const fracDigits = fracPartRaw.replace(/\D/g, '').slice(0, 4).padEnd(4, '0');
  return BigInt(`${intDigits}${fracDigits}`);
}

function computeScaledPercentage(value: bigint, max: bigint): number {
  if (max <= 0n || value <= 0n) return 0;
  const pct = (value * 100n) / max;
  return Math.max(2, Math.min(100, Number(pct)));
}

export function DashboardCharts({
  pipelines,
  isLoading,
}: DashboardChartsProps) {
  const flatStages = useMemo(
    () =>
      (pipelines ?? []).flatMap((pipeline) =>
        pipeline.stages.map((stage) => ({
          pipelineId: pipeline.id,
          pipelineName: pipeline.name,
          ...stage,
        })),
      ),
    [pipelines],
  );

  const availableCurrencies = useMemo(() => {
    const set = new Set<string>();
    for (const stage of flatStages) {
      for (const total of stage.totalsByCurrency) {
        set.add(total.currency);
      }
    }
    return Array.from(set).sort();
  }, [flatStages]);

  const [selectedCurrency, setSelectedCurrency] = useState<string>('');

  useEffect(() => {
    if (availableCurrencies.length === 0) {
      setSelectedCurrency('');
      return;
    }
    if (!availableCurrencies.includes(selectedCurrency)) {
      setSelectedCurrency(availableCurrencies[0]!);
    }
  }, [availableCurrencies, selectedCurrency]);

  if (isLoading || !pipelines) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {[0, 1].map((idx) => (
          <div
            key={idx}
            className="rounded-lg border border-stroke bg-surface p-4 space-y-3"
          >
            <Skeleton className="h-4 w-44" />
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-4/5" />
            <Skeleton className="h-5 w-3/5" />
          </div>
        ))}
      </div>
    );
  }

  const maxDealCount = flatStages.reduce(
    (max, stage) => (stage.dealCount > max ? stage.dealCount : max),
    0,
  );

  const activeCurrency = selectedCurrency || availableCurrencies[0] || '';
  const maxCurrencyAmount = flatStages.reduce((max, stage) => {
    const entry = stage.totalsByCurrency.find(
      (t) => t.currency === activeCurrency,
    );
    if (!entry) return max;
    const val = decimalToScaledBigInt(entry.totalAmount);
    return val > max ? val : max;
  }, 0n);

  const showPipelinePrefix = pipelines.length > 1;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Stage Deal Distribution */}
        <section
          aria-label="Deal distribution by stage"
          className="rounded-lg border border-stroke bg-surface p-4"
        >
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="text-sm font-semibold text-content">
                Deals by Stage
              </h2>
              <p className="text-[11px] text-content-muted">
                Active deals across all active pipeline stages
              </p>
            </div>
          </div>

          {flatStages.length === 0 ? (
            <p className="text-xs text-content-muted py-6 text-center">
              No active pipeline stages configured.
            </p>
          ) : (
            <div className="space-y-2.5">
              {flatStages.map((stage) => {
                const widthPct =
                  maxDealCount > 0 && stage.dealCount > 0
                    ? Math.max(4, Math.round((stage.dealCount / maxDealCount) * 100))
                    : 0;
                const label = showPipelinePrefix
                  ? `${stage.pipelineName} · ${stage.name}`
                  : stage.name;

                return (
                  <div key={stage.id} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="truncate font-medium text-content">
                          {label}
                        </span>
                        <span
                          className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium ${STAGE_TYPE_BADGE_CLASS[stage.stageType]}`}
                        >
                          {stage.probability}%
                        </span>
                      </div>
                      <span className="text-content-muted tabular-nums shrink-0">
                        {stage.dealCount} {stage.dealCount === 1 ? 'deal' : 'deals'}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-surface-muted overflow-hidden">
                      {widthPct > 0 && (
                        <div
                          className={`h-full rounded-full ${STAGE_TYPE_BAR_CLASS[stage.stageType]}`}
                          style={{ width: `${widthPct}%` }}
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Stage Value Breakdown (Single Currency per Chart) */}
        <section
          aria-label="Stage value breakdown"
          className="rounded-lg border border-stroke bg-surface p-4"
        >
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="text-sm font-semibold text-content">
                Stage Value Breakdown
              </h2>
              <p className="text-[11px] text-content-muted">
                Monetary totals separated by currency
              </p>
            </div>
            {availableCurrencies.length > 1 && (
              <div className="flex items-center gap-1">
                <label
                  htmlFor="dashboard-chart-currency"
                  className="sr-only"
                >
                  Chart currency
                </label>
                <select
                  id="dashboard-chart-currency"
                  aria-label="Chart currency"
                  value={activeCurrency}
                  onChange={(e) => setSelectedCurrency(e.target.value)}
                  className="h-7 rounded border border-stroke bg-surface px-2 text-xs text-content focus:outline-none focus:ring-1 focus:ring-accent"
                >
                  {availableCurrencies.map((cur) => (
                    <option key={cur} value={cur}>
                      {cur}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {flatStages.length === 0 ? (
            <p className="text-xs text-content-muted py-6 text-center">
              No active pipeline stages configured.
            </p>
          ) : availableCurrencies.length === 0 ? (
            <p className="text-xs text-content-muted py-6 text-center">
              No deals with monetary totals in the selected pipelines.
            </p>
          ) : (
            <div className="space-y-2.5">
              {flatStages.map((stage) => {
                const entry = stage.totalsByCurrency.find(
                  (t) => t.currency === activeCurrency,
                );
                const scaled = entry
                  ? decimalToScaledBigInt(entry.totalAmount)
                  : 0n;
                const widthPct = computeScaledPercentage(
                  scaled,
                  maxCurrencyAmount,
                );
                const label = showPipelinePrefix
                  ? `${stage.pipelineName} · ${stage.name}`
                  : stage.name;

                return (
                  <div key={stage.id} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-content">
                        {label}
                      </span>
                      <span className="text-content-muted tabular-nums shrink-0">
                        {entry
                          ? formatDealCurrency(entry.totalAmount, entry.currency)
                          : '—'}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-surface-muted overflow-hidden">
                      {widthPct > 0 && (
                        <div
                          className={`h-full rounded-full ${STAGE_TYPE_BAR_CLASS[stage.stageType]}`}
                          style={{ width: `${widthPct}%` }}
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Pipeline & Stage Summary Table */}
      <section
        aria-label="Pipeline and stage breakdown"
        className="rounded-lg border border-stroke bg-surface overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-stroke flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-content">
              Pipeline &amp; Stage Summary
            </h2>
            <p className="text-[11px] text-content-muted">
              All active pipelines and stages with currency-separated totals
            </p>
          </div>
        </div>

        {pipelines.length === 0 ? (
          <p className="text-xs text-content-muted p-6 text-center">
            No active pipelines found.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-stroke bg-surface-subtle text-content-muted">
                  <th className="py-2 px-4 font-medium">Pipeline</th>
                  <th className="py-2 px-4 font-medium">Stage</th>
                  <th className="py-2 px-4 font-medium">Type</th>
                  <th className="py-2 px-4 font-medium text-right">Prob.</th>
                  <th className="py-2 px-4 font-medium text-right">Deals</th>
                  <th className="py-2 px-4 font-medium text-right">
                    Totals by Currency
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stroke">
                {pipelines.flatMap((pipeline) =>
                  pipeline.stages.length === 0 ? (
                    <tr key={pipeline.id} className="hover:bg-surface-hover/50">
                      <td className="py-2.5 px-4 font-medium text-content">
                        {pipeline.name}
                      </td>
                      <td
                        colSpan={5}
                        className="py-2.5 px-4 text-content-muted"
                      >
                        No active stages
                      </td>
                    </tr>
                  ) : (
                    pipeline.stages.map((stage) => (
                      <tr
                        key={stage.id}
                        className="hover:bg-surface-hover/50 transition-colors"
                      >
                        <td className="py-2.5 px-4 font-medium text-content">
                          {pipeline.name}
                        </td>
                        <td className="py-2.5 px-4 text-content">
                          {stage.name}
                        </td>
                        <td className="py-2.5 px-4">
                          <span
                            className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium capitalize ${STAGE_TYPE_BADGE_CLASS[stage.stageType]}`}
                          >
                            {stage.stageType}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right text-content-muted tabular-nums">
                          {stage.probability}%
                        </td>
                        <td className="py-2.5 px-4 text-right text-content tabular-nums">
                          {stage.dealCount}
                          {stage.unpricedDealCount > 0 && (
                            <span className="ml-1 text-[10px] text-content-faint">
                              ({stage.unpricedDealCount} unpriced)
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right tabular-nums">
                          {stage.totalsByCurrency.length === 0 ? (
                            <span className="text-content-muted">—</span>
                          ) : (
                            <div className="flex flex-wrap justify-end gap-x-3 gap-y-0.5">
                              {stage.totalsByCurrency.map((t) => (
                                <span
                                  key={t.currency}
                                  className="text-content font-medium"
                                >
                                  {formatDealCurrency(t.totalAmount, t.currency)}
                                  <span className="ml-1 text-[10px] text-content-faint">
                                    {t.currency}
                                  </span>
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  ),
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
