import React, { useState, useEffect, useRef } from 'react';
import { ExternalLink } from 'lucide-react';
import { FieldType } from '@crm/shared';

export interface CurrencyValue {
  amount: number;
  currency: string;
}

interface InlineCellProps {
  value: unknown;
  fieldType: FieldType | 'uuid';
  isCustom?: boolean;
  options?: string[];
  onSave: (newValue: unknown) => Promise<unknown>;
  isEditing?: boolean;
  onStartEdit?: () => void;
  onCancelEdit?: () => void;
  onNavigateNext?: () => void;
  isFocused?: boolean;
  onFocus?: () => void;
  readOnly?: boolean;
}

export function InlineCell({
  value,
  fieldType,
  options = [],
  onSave,
  isEditing,
  onStartEdit,
  onCancelEdit,
  onNavigateNext,
  isFocused,
  onFocus,
  readOnly,
}: InlineCellProps) {
  // Local edit draft
  const [draft, setDraft] = useState<unknown>(value);
  const [saving, setSaving] = useState(false);
  const cellRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Sync draft when value prop changes and not currently editing
  useEffect(() => {
    if (!isEditing) {
      setDraft(value);
    }
  }, [value, isEditing]);

  // Focus input when editing starts
  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      if (typeof draft === 'string') {
        inputRef.current.select();
      }
    }
  }, [isEditing]);

  // Maintain grid cell focus
  useEffect(() => {
    if (isFocused && !isEditing && cellRef.current) {
      cellRef.current.focus();
    }
  }, [isFocused, isEditing]);

  const handleCommit = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onSave(draft);
      onCancelEdit?.();
    } catch {
      // Revert draft on error
      setDraft(value);
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    setDraft(value);
    onCancelEdit?.();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!isEditing) {
      if (e.key === 'Enter' && !readOnly) {
        e.preventDefault();
        onStartEdit?.();
      }
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      handleCommit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      handleCancel();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      handleCommit();
      onNavigateNext?.();
    }
  };

  // --- RENDER READ-ONLY VALUE (Strictly plain text & safe URL links) ---
  const renderFormattedValue = () => {
    if (value === null || value === undefined || value === '') {
      return <span className="text-content-faint select-none">—</span>;
    }

    if (fieldType === 'boolean') {
      return (
        <span
          className={`inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium ${
            value ? 'bg-success/10 text-success' : 'bg-surface-muted text-content-muted'
          }`}
        >
          {value ? 'Yes' : 'No'}
        </span>
      );
    }

    if (fieldType === 'url') {
      const strVal = String(value);
      const isSafeHttp = /^https?:\/\//i.test(strVal);
      if (isSafeHttp) {
        return (
          <a
            href={strVal}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 text-accent hover:underline truncate max-w-full"
          >
            <span className="truncate">{strVal}</span>
            <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
          </a>
        );
      }
      return <span className="truncate">{strVal}</span>;
    }

    if (fieldType === 'currency') {
      const cur = value as CurrencyValue;
      if (typeof cur === 'object' && cur !== null && 'amount' in cur) {
        return (
          <span className="font-mono text-[12px] truncate">
            {cur.currency || 'USD'} {Number(cur.amount).toLocaleString()}
          </span>
        );
      }
      return <span className="truncate">{String(value)}</span>;
    }

    if (fieldType === 'multi_select' && Array.isArray(value)) {
      if (value.length === 0) return <span className="text-content-faint">—</span>;
      return (
        <div className="flex items-center gap-1 overflow-hidden truncate">
          {(value as string[]).map((v) => (
            <span
              key={v}
              className="text-[10px] bg-surface-muted text-content-muted px-1.5 py-0.5 rounded shrink-0"
            >
              {v}
            </span>
          ))}
        </div>
      );
    }

    if (fieldType === 'date') {
      const str = String(value);
      const d = new Date(str);
      const formatted = !isNaN(d.getTime()) ? d.toLocaleDateString() : str;
      return <span className="truncate">{formatted}</span>;
    }

    return <span className="truncate">{String(value)}</span>;
  };

  // --- RENDER ACTIVE INLINE EDITOR ---
  const renderEditor = () => {
    if (fieldType === 'boolean') {
      return (
        <select
          value={draft ? 'true' : 'false'}
          onChange={(e) => setDraft(e.target.value === 'true')}
          onBlur={handleCommit}
          onKeyDown={handleKeyDown}
          autoFocus
          className="h-7 w-full rounded border border-accent bg-surface px-1.5 text-xs text-content outline-none"
        >
          <option value="true">Yes</option>
          <option value="false">No</option>
        </select>
      );
    }

    if (fieldType === 'select') {
      return (
        <select
          value={String(draft ?? '')}
          onChange={(e) => setDraft(e.target.value || null)}
          onBlur={handleCommit}
          onKeyDown={handleKeyDown}
          autoFocus
          className="h-7 w-full rounded border border-accent bg-surface px-1.5 text-xs text-content outline-none"
        >
          <option value="">None</option>
          {options.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      );
    }

    if (fieldType === 'date') {
      const dateVal = typeof draft === 'string' ? draft.substring(0, 10) : '';
      return (
        <input
          ref={inputRef}
          type="date"
          value={dateVal}
          onChange={(e) => setDraft(e.target.value ? new Date(e.target.value).toISOString() : null)}
          onBlur={handleCommit}
          onKeyDown={handleKeyDown}
          className="h-7 w-full rounded border border-accent bg-surface px-1.5 text-xs text-content outline-none"
        />
      );
    }

    if (fieldType === 'number') {
      return (
        <input
          ref={inputRef}
          type="number"
          value={draft !== null && draft !== undefined ? String(draft) : ''}
          onChange={(e) => setDraft(e.target.value === '' ? null : Number(e.target.value))}
          onBlur={handleCommit}
          onKeyDown={handleKeyDown}
          className="h-7 w-full rounded border border-accent bg-surface px-1.5 text-xs text-content outline-none"
        />
      );
    }

    if (fieldType === 'currency') {
      const cur = (draft as CurrencyValue) || { amount: 0, currency: 'USD' };
      return (
        <div className="flex items-center gap-1 w-full" onBlur={handleCommit}>
          <input
            type="text"
            maxLength={3}
            value={cur.currency || 'USD'}
            onChange={(e) => setDraft({ ...cur, currency: e.target.value.toUpperCase() })}
            onKeyDown={handleKeyDown}
            className="h-7 w-12 text-center rounded border border-accent bg-surface px-1 text-xs text-content uppercase outline-none font-mono"
          />
          <input
            ref={inputRef}
            type="number"
            value={cur.amount !== undefined ? String(cur.amount) : ''}
            onChange={(e) => setDraft({ ...cur, amount: Number(e.target.value) })}
            onKeyDown={handleKeyDown}
            className="h-7 flex-1 rounded border border-accent bg-surface px-1.5 text-xs text-content outline-none"
          />
        </div>
      );
    }

    if (fieldType === 'multi_select') {
      const selectedArr = Array.isArray(draft) ? (draft as string[]) : [];
      return (
        <div
          className="flex flex-wrap items-center gap-1 p-1 rounded border border-accent bg-surface w-full"
          onBlur={handleCommit}
          tabIndex={0}
          onKeyDown={handleKeyDown}
        >
          {options.map((opt) => {
            const isSelected = selectedArr.includes(opt);
            return (
              <button
                key={opt}
                type="button"
                onClick={() => {
                  const next = isSelected
                    ? selectedArr.filter((s) => s !== opt)
                    : [...selectedArr, opt];
                  setDraft(next);
                }}
                className={`text-[10px] px-1.5 py-0.5 rounded border transition-colors ${
                  isSelected
                    ? 'bg-accent text-white border-accent'
                    : 'bg-surface-muted text-content border-stroke'
                }`}
              >
                {opt}
              </button>
            );
          })}
        </div>
      );
    }

    // Default string input (text, email, phone, url)
    return (
      <input
        ref={inputRef}
        type={fieldType === 'email' ? 'email' : 'text'}
        value={typeof draft === 'string' ? draft : ''}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={handleCommit}
        onKeyDown={handleKeyDown}
        className="h-7 w-full rounded border border-accent bg-surface px-1.5 text-xs text-content outline-none"
      />
    );
  };

  return (
    <div
      ref={cellRef}
      role="gridcell"
      tabIndex={isFocused ? 0 : -1}
      onClick={onFocus}
      onDoubleClick={() => !readOnly && onStartEdit?.()}
      onKeyDown={handleKeyDown}
      className={`h-full w-full flex items-center px-2 text-xs truncate transition-colors outline-none cursor-default ${
        isFocused ? 'ring-1 ring-accent bg-accent-subtle/30' : ''
      }`}
    >
      {isEditing ? renderEditor() : renderFormattedValue()}
    </div>
  );
}
