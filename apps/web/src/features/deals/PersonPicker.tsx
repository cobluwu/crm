import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, ChevronDown, Search, User, X } from 'lucide-react';
import { PaginatedResponse, PersonResponse } from '@crm/shared';
import { api, apiEndpoints } from '../../lib/api-client';

export interface PersonSummary {
  id: string;
  firstName: string;
  lastName: string | null;
  email: string | null;
}

interface PersonPickerProps {
  workspaceId: string;
  value: PersonSummary | null;
  onChange: (person: PersonSummary | null) => void;
  disabled?: boolean;
}

export function PersonPicker({
  workspaceId,
  value,
  onChange,
  disabled,
}: PersonPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PersonResponse[]>([]);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const hasLoadedInitialRef = useRef(false);
  const requestSeqRef = useRef(0);

  const loadPeople = useCallback(
    async (searchText: string, seq: number, isCancelled: () => boolean) => {
      try {
        const searchParam = searchText.trim()
          ? `&search=${encodeURIComponent(searchText.trim())}`
          : '';
        const res = await api.get<PaginatedResponse<PersonResponse>>(
          apiEndpoints.people.list(workspaceId, `limit=20${searchParam}`),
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
            : 'Failed to load contacts',
        );
      } finally {
        if (!isCancelled() && seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [workspaceId],
  );

  useEffect(() => {
    requestSeqRef.current += 1;
    hasLoadedInitialRef.current = false;
    setOpen(false);
    setQuery('');
    setResults([]);
    setLoading(false);
    setFetchError(null);
  }, [workspaceId]);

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

    const delayMs = !hasLoadedInitialRef.current && !query.trim() ? 0 : 200;
    const handler = window.setTimeout(() => {
      void loadPeople(query, seq, () => cancelled);
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(handler);
    };
  }, [open, query, loadPeople]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const formatPersonName = (p: PersonSummary) =>
    `${p.firstName}${p.lastName ? ` ${p.lastName}` : ''}`;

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
      <button
        type="button"
        disabled={disabled}
        aria-expanded={open}
        aria-label="Select primary contact"
        onClick={handleToggleOpen}
        className={`flex h-8 w-full items-center justify-between rounded border border-stroke bg-surface px-2 text-xs text-left transition-colors ${
          disabled
            ? 'opacity-60 cursor-not-allowed'
            : 'hover:border-stroke-hover cursor-pointer'
        } ${open ? 'border-accent ring-1 ring-accent' : ''}`}
      >
        <div className="flex items-center gap-1.5 truncate">
          <User className="h-3.5 w-3.5 text-content-muted shrink-0" />
          {value ? (
            <span className="truncate text-content font-medium">
              {formatPersonName(value)}
              {value.email && (
                <span className="ml-1 text-content-faint font-normal text-[11px]">
                  ({value.email})
                </span>
              )}
            </span>
          ) : (
            <span className="text-content-faint">Select contact...</span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0 ml-1">
          {value && !disabled && (
            <span
              role="button"
              tabIndex={0}
              aria-label="Clear selected contact"
              onClick={(e) => {
                e.stopPropagation();
                onChange(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  onChange(null);
                }
              }}
              className="p-0.5 text-content-faint hover:text-danger rounded"
              title="Clear contact link"
            >
              <X className="h-3 w-3" />
            </span>
          )}
          <ChevronDown className="h-3.5 w-3.5 text-content-muted" />
        </div>
      </button>

      {open && (
        <div className="absolute left-0 top-9 z-50 w-full min-w-[240px] rounded-md border border-stroke bg-surface p-1.5 shadow-modal">
          <div className="flex items-center border-b border-stroke px-2 py-1 gap-1.5 mb-1">
            <Search className="h-3.5 w-3.5 text-content-muted shrink-0" />
            <input
              type="text"
              name="personSearch"
              aria-label="Search contacts"
              placeholder="Search people..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full bg-transparent text-xs text-content outline-none placeholder:text-content-faint"
              autoFocus
            />
          </div>

          <div className="max-h-48 overflow-y-auto text-xs" role="listbox">
            {loading ? (
              <div
                role="status"
                className="p-3 text-center text-xs text-content-muted"
              >
                {query.trim() ? 'Searching contacts...' : 'Loading contacts...'}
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
                    void loadPeople(query, seq, () => false);
                  }}
                  className="rounded border border-stroke px-2 py-0.5 text-[11px] font-medium text-content hover:bg-surface-hover"
                >
                  Retry
                </button>
              </div>
            ) : results.length === 0 ? (
              <div className="p-3 text-center text-xs text-content-muted">
                {query.trim() ? 'No matching contacts' : 'No contacts found'}
              </div>
            ) : (
              results.map((person) => {
                const isSelected = value?.id === person.id;
                return (
                  <button
                    key={person.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onChange({
                        id: person.id,
                        firstName: person.firstName,
                        lastName: person.lastName,
                        email: person.email,
                      });
                      setOpen(false);
                      setQuery('');
                    }}
                    className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs transition-colors ${
                      isSelected
                        ? 'bg-accent/10 text-accent font-medium'
                        : 'text-content hover:bg-surface-hover'
                    }`}
                  >
                    <div className="truncate">
                      <span>{formatPersonName(person)}</span>
                      {person.email && (
                        <span className="ml-1.5 text-content-faint text-[10px]">
                          {person.email}
                        </span>
                      )}
                    </div>
                    {isSelected && (
                      <Check className="h-3.5 w-3.5 text-accent shrink-0" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
