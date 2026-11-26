import React from 'react';
import {
  Briefcase,
  Scale,
  CalendarClock,
  Trophy,
} from 'lucide-react';
import { DashboardSummaryResponse } from '@crm/shared';
import { formatDealCurrency } from '../deals/deal-formatters';
import { Skeleton } from '../../components/ui/skeleton';

interface DashboardKpiCardsProps {
  summary: DashboardSummaryResponse | undefined;
  isLoading: boolean;
}

function formatDealCountLabel(dealCount: number, unpricedDealCount: number): string {
  const dealLabel = `${dealCount} ${dealCount === 1 ? 'deal' : 'deals'}`;
  if (unpricedDealCount > 0) {
    return `${dealLabel} (${unpricedDealCount} unpriced)`;
  }
  return dealLabel;
}

export function DashboardKpiCards({
  summary,
  isLoading,
}: DashboardKpiCardsProps) {
  if (isLoading || !summary) {
    return (
      <div
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
        aria-label="Loading KPI summary"
      >
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="rounded-lg border border-stroke bg-surface p-4 space-y-3"
          >
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-7 w-36" />
            <Skeleton className="h-3.5 w-24" />
          </div>
        ))}
      </div>
    );
  }

  const { openPipeline, expectedClosing, wonRevenue, period } = summary;
  const periodLabel = `${period.closeFrom} – ${period.closeTo} UTC`;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      {/* 1. Open Pipeline */}
      <section
        aria-label="Open Pipeline"
        className="rounded-lg border border-stroke bg-surface p-4 flex flex-col justify-between"
      >
        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-content-muted">
              Open Pipeline
            </span>
            <Briefcase className="h-4 w-4 text-content-faint shrink-0" />
          </div>
          <div className="mt-2.5 space-y-1.5">
            {openPipeline.totalsByCurrency.length === 0 ? (
              <p className="text-lg font-semibold text-content-muted">—</p>
            ) : (
              openPipeline.totalsByCurrency.map((item) => (
                <div
                  key={item.currency}
                  className="flex items-baseline justify-between gap-2"
                >
                  <span className="text-lg font-semibold text-content tabular-nums">
                    {formatDealCurrency(item.totalAmount, item.currency)}
                  </span>
                  <span className="text-[11px] font-medium text-content-faint">
                    {item.currency} · {item.dealCount}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
        <div className="mt-3 pt-2.5 border-t border-stroke flex items-center justify-between text-[11px] text-content-muted">
          <span>
            {formatDealCountLabel(
              openPipeline.dealCount,
              openPipeline.unpricedDealCount,
            )}
          </span>
          <span className="text-content-faint">All open stages</span>
        </div>
      </section>

      {/* 2. Weighted Pipeline */}
      <section
        aria-label="Weighted Pipeline"
        className="rounded-lg border border-stroke bg-surface p-4 flex flex-col justify-between"
      >
        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-content-muted">
              Weighted Pipeline
            </span>
            <Scale className="h-4 w-4 text-content-faint shrink-0" />
          </div>
          <div className="mt-2.5 space-y-1.5">
            {openPipeline.totalsByCurrency.length === 0 ? (
              <p className="text-lg font-semibold text-content-muted">—</p>
            ) : (
              openPipeline.totalsByCurrency.map((item) => (
                <div
                  key={item.currency}
                  className="flex items-baseline justify-between gap-2"
                >
                  <span className="text-lg font-semibold text-content tabular-nums">
                    {formatDealCurrency(item.weightedAmount, item.currency)}
                  </span>
                  <span className="text-[11px] font-medium text-content-faint">
                    {item.currency} · {item.dealCount}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
        <div className="mt-3 pt-2.5 border-t border-stroke flex items-center justify-between text-[11px] text-content-muted">
          <span>
            {formatDealCountLabel(
              openPipeline.dealCount,
              openPipeline.unpricedDealCount,
            )}
          </span>
          <span className="text-content-faint">Probability-adjusted</span>
        </div>
      </section>

      {/* 3. Expected Closing */}
      <section
        aria-label="Expected Closing"
        className="rounded-lg border border-stroke bg-surface p-4 flex flex-col justify-between"
      >
        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-content-muted">
              Expected Closing
            </span>
            <CalendarClock className="h-4 w-4 text-content-faint shrink-0" />
          </div>
          <div className="mt-2.5 space-y-2">
            {expectedClosing.totalsByCurrency.length === 0 ? (
              <p className="text-lg font-semibold text-content-muted">—</p>
            ) : (
              expectedClosing.totalsByCurrency.map((item) => (
                <div key={item.currency} className="space-y-0.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-lg font-semibold text-content tabular-nums">
                      {formatDealCurrency(item.totalAmount, item.currency)}
                    </span>
                    <span className="text-[11px] font-medium text-content-faint">
                      {item.currency} · {item.dealCount}
                    </span>
                  </div>
                  <div className="text-[11px] text-content-muted tabular-nums">
                    Weighted:{' '}
                    {formatDealCurrency(item.weightedAmount, item.currency)}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
        <div className="mt-3 pt-2.5 border-t border-stroke flex items-center justify-between text-[11px] text-content-muted gap-2">
          <span>
            {formatDealCountLabel(
              expectedClosing.dealCount,
              expectedClosing.unpricedDealCount,
            )}
          </span>
          <span className="text-content-faint truncate">{periodLabel}</span>
        </div>
      </section>

      {/* 4. Won Revenue */}
      <section
        aria-label="Won Revenue"
        className="rounded-lg border border-stroke bg-surface p-4 flex flex-col justify-between"
      >
        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-content-muted">
              Won Revenue
            </span>
            <Trophy className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </div>
          <div className="mt-2.5 space-y-1.5">
            {wonRevenue.totalsByCurrency.length === 0 ? (
              <p className="text-lg font-semibold text-content-muted">—</p>
            ) : (
              wonRevenue.totalsByCurrency.map((item) => (
                <div
                  key={item.currency}
                  className="flex items-baseline justify-between gap-2"
                >
                  <span className="text-lg font-semibold text-content tabular-nums">
                    {formatDealCurrency(item.totalAmount, item.currency)}
                  </span>
                  <span className="text-[11px] font-medium text-content-faint">
                    {item.currency} · {item.dealCount}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
        <div className="mt-3 pt-2.5 border-t border-stroke flex items-center justify-between text-[11px] text-content-muted gap-2">
          <span>
            {formatDealCountLabel(
              wonRevenue.dealCount,
              wonRevenue.unpricedDealCount,
            )}
          </span>
          <span className="text-content-faint truncate">{periodLabel}</span>
        </div>
      </section>
    </div>
  );
}
