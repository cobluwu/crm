import React, { useEffect, useState } from 'react';
import { Pencil } from 'lucide-react';
import { normalizeMonetaryAmount } from '@crm/shared';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import {
  SUPPORTED_DEAL_CURRENCIES,
  formatDealCurrency,
} from './deal-formatters';

interface DealAmountFieldProps {
  workspaceId?: string;
  dealId?: string;
  amount: string | null;
  currency: string;
  isSaving?: boolean;
  onSave: (next: {
    amount: string | null;
    currency: string;
  }) => Promise<unknown>;
}

export function DealAmountField({
  workspaceId,
  dealId,
  amount,
  currency,
  isSaving = false,
  onSave,
}: DealAmountFieldProps) {
  const [editing, setEditing] = useState(false);
  const [draftAmount, setDraftAmount] = useState(amount ?? '');
  const [draftCurrency, setDraftCurrency] = useState(currency);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    setEditing(false);
    setValidationError(null);
  }, [workspaceId, dealId]);

  useEffect(() => {
    if (!editing) {
      setDraftAmount(amount ?? '');
      setDraftCurrency(currency);
      setValidationError(null);
    }
  }, [amount, currency, editing]);

  const handleCancel = () => {
    setDraftAmount(amount ?? '');
    setDraftCurrency(currency);
    setValidationError(null);
    setEditing(false);
  };

  const handleSave = async () => {
    setValidationError(null);
    const trimmed = draftAmount.trim();
    const nextCurrency = draftCurrency.trim().toUpperCase();

    let nextNormalized: string | null = null;
    if (trimmed.length > 0) {
      const check = normalizeMonetaryAmount(trimmed, nextCurrency);
      if (!check.ok) {
        setValidationError(check.message);
        return;
      }
      nextNormalized = check.value;
    }

    // No-op check comparing canonicalized decimal strings
    let currentNormalized: string | null = null;
    if (amount !== null && amount.trim().length > 0) {
      const currentCheck = normalizeMonetaryAmount(amount, currency);
      currentNormalized = currentCheck.ok ? currentCheck.value : amount.trim();
    }

    if (nextNormalized === currentNormalized && nextCurrency === currency) {
      setEditing(false);
      return;
    }

    try {
      await onSave({ amount: nextNormalized, currency: nextCurrency });
      setEditing(false);
    } catch {
      // Keep editor open or rely on toast/stale banner from parent hook
    }
  };

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        aria-label="Edit amount and currency"
        className="group flex h-8 w-full items-center justify-between rounded border border-stroke bg-surface-subtle px-2.5 text-left text-xs transition-colors hover:border-stroke-hover hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <span className="flex items-center gap-1.5 truncate">
          <span className="font-mono font-medium text-content">
            {formatDealCurrency(amount, currency)}
          </span>
          {amount !== null && (
            <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[10px] font-mono text-content-faint dark:text-content-muted">
              {currency}
            </span>
          )}
        </span>
        <Pencil className="h-3 w-3 shrink-0 text-content-faint opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity" />
      </button>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-col sm:flex-row gap-1.5">
        <Input
          id="deal-detail-amount"
          name="amount"
          type="text"
          inputMode="decimal"
          aria-label="Deal amount"
          placeholder="0.00"
          value={draftAmount}
          disabled={isSaving}
          autoFocus
          onChange={(e) => {
            setDraftAmount(e.target.value);
            if (validationError) setValidationError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void handleSave();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              handleCancel();
            }
          }}
          className="h-8 text-xs font-mono"
        />
        <select
          id="deal-detail-currency"
          name="currency"
          aria-label="Deal currency"
          value={draftCurrency}
          disabled={isSaving}
          onChange={(e) => {
            setDraftCurrency(e.target.value);
            if (validationError) setValidationError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              handleCancel();
            }
          }}
          className="h-8 rounded border border-stroke bg-surface px-2 text-xs text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:w-40"
        >
          {SUPPORTED_DEAL_CURRENCIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.code}
            </option>
          ))}
        </select>
      </div>

      {validationError && (
        <p role="alert" className="text-[11px] text-danger">
          {validationError}
        </p>
      )}

      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          size="sm"
          isLoading={isSaving}
          disabled={isSaving}
          onClick={() => void handleSave()}
          className="h-7 text-[11px]"
        >
          Save
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={isSaving}
          onClick={handleCancel}
          className="h-7 text-[11px]"
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}
