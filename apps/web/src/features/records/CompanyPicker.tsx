import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Building2, X, Search, Check, ChevronDown, AlertCircle } from 'lucide-react';
import { api, apiEndpoints } from '../../lib/api-client';
import { PaginatedResponse, CompanyResponse } from '@crm/shared';

export interface CompanySummary {
  id: string;
  name: string;
  domain?: string | null;
}

interface CompanyPickerProps {
  workspaceId: string;
  value: CompanySummary | null;
  onChange: (company: CompanySummary | null) => void;
  disabled?: boolean;
}

export function CompanyPicker({
  workspaceId,
  value,
  onChange,
  disabled,
}: CompanyPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CompanyResponse[]>([]);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const hasLoadedInitialRef = useRef(false);
  const requestSeqRef = useRef(0);

  const loadCompanies = useCallback(
    async (searchText: string, seq: number, isCancelled: () => boolean) => {
      try {
        const searchParam = searchText.trim()
          ? `&search=${encodeURIComponent(searchText.trim())}`
          : '';
        const res = await api.get<PaginatedResponse<CompanyResponse>>(
          apiEndpoints.companies.list(workspaceId, `limit=20${searchParam}`),
        );
        if (isCancelled() || seq !== requestSeqRef.current) return;
        hasLoadedInitialRef.current = true;
        setResults(res.data);
        setFetchError(null);
      } catch (err) {
        if (isCancelled() || seq !== requestSeqRef.current) return;
        hasLoadedInitialRef.current = true;
        setFetchError(
          err instanceof Error && err.message
            ? err.message
            : 'Failed to load companies',
        );
      } finally {
        if (!isCancelled() && seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [workspaceId],
  );

  // Reset state cleanly on workspace switch
  useEffect(() => {
    requestSeqRef.current += 1;
    hasLoadedInitialRef.current = false;
    setOpen(false);
    setQuery('');
    setResults([]);
    setLoading(false);
    setFetchError(null);
  }, [workspaceId]);

  // Immediate initial load on open, debounced search while open
  useEffect(() => {
    if (!open) {
      requestSeqRef.current += 1;
      hasLoadedInitialRef.current = false;
      setLoading(false);
      setFetchError(null);
      return;
    }

    let cancelled = false;
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setFetchError(null);

    const delayMs = !hasLoadedInitialRef.current && !query.trim() ? 0 : 250;
    const handler = window.setTimeout(() => {
      void loadCompanies(query, seq, () => cancelled);
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(handler);
    };
  }, [open, query, loadCompanies]);

  // Click outside listener
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleToggleOpen = () => {
    if (disabled) return;
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        setLoading(true);
        setFetchError(null);
      }
      return next;
    });
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div
        onClick={handleToggleOpen}
        className={`flex h-8 items-center justify-between rounded border border-stroke bg-surface px-2 text-xs transition-colors cursor-pointer ${
          disabled ? 'opacity-60 cursor-not-allowed' : 'hover:border-stroke-strong'
        } ${open ? 'border-accent ring-1 ring-accent' : ''}`}
      >
        <div className="flex items-center gap-1.5 truncate">
          <Building2 className="h-3.5 w-3.5 text-content-muted shrink-0" />
          {value ? (
            <span className="truncate text-content font-medium">
              {value.name}
              {value.domain && (
                <span className="ml-1 text-content-faint font-normal font-mono text-[11px]">
                  ({value.domain})
                </span>
              )}
            </span>
          ) : (
            <span className="text-content-faint">Select company...</span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0 ml-1">
          {value && !disabled && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onChange(null);
              }}
              className="p-0.5 text-content-faint hover:text-danger rounded"
              title="Clear company link"
            >
              <X className="h-3 w-3" />
            </button>
          )}
          <ChevronDown className="h-3.5 w-3.5 text-content-muted" />
        </div>
      </div>

      {open && (
        <div className="absolute left-0 top-9 z-50 w-full min-w-[240px] max-w-[340px] rounded-md border border-stroke bg-surface p-1.5 shadow-modal animate-in fade-in-0 duration-100">
          <div className="flex items-center border-b border-stroke px-2 py-1 gap-1.5 mb-1">
            <Search className="h-3.5 w-3.5 text-content-muted shrink-0" />
            <input
              type="text"
              name="companySearch"
              aria-label="Search companies"
              placeholder="Search companies..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full bg-transparent text-xs text-content outline-none placeholder:text-content-faint"
              autoFocus
            />
          </div>

          <div className="max-h-48 overflow-y-auto text-xs">
            {loading ? (
              <div role="status" className="p-3 text-center text-xs text-content-muted">
                {query.trim() ? 'Searching companies...' : 'Loading companies...'}
              </div>
            ) : fetchError ? (
              <div
                role="alert"
                className="flex flex-col items-center gap-1.5 p-3 text-center text-xs text-danger"
              >
                <div className="flex items-center gap-1">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{fetchError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const seq = ++requestSeqRef.current;
                    setLoading(true);
                    setFetchError(null);
                    void loadCompanies(query, seq, () => false);
                  }}
                  className="rounded border border-stroke px-2 py-0.5 text-[11px] font-medium text-content hover:bg-surface-hover"
                >
                  Retry
                </button>
              </div>
            ) : results.length === 0 ? (
              <div className="p-3 text-center text-xs text-content-muted">
                {query.trim() ? 'No matching companies' : 'No companies found'}
              </div>
            ) : (
              results.map((comp) => {
                const isSelected = value?.id === comp.id;
                return (
                  <div
                    key={comp.id}
                    onClick={() => {
                      onChange({ id: comp.id, name: comp.name, domain: comp.domain });
                      setOpen(false);
                      setQuery('');
                    }}
                    className={`flex items-center justify-between rounded px-2 py-1.5 cursor-pointer text-xs transition-colors ${
                      isSelected
                        ? 'bg-accent/10 text-accent font-medium'
                        : 'text-content hover:bg-surface-hover'
                    }`}
                  >
                    <div className="truncate">
                      <span>{comp.name}</span>
                      {comp.domain && (
                        <span className="ml-1.5 text-content-faint font-mono text-[10px]">
                          {comp.domain}
                        </span>
                      )}
                    </div>
                    {isSelected && <Check className="h-3.5 w-3.5 text-accent shrink-0" />}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
