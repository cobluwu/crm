import React, { useEffect, useState } from 'react';
import { PipelineStageResponse } from '@crm/shared';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Button } from '../../components/ui/button';

interface LossReasonDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetStage: PipelineStageResponse | null;
  initialLossReason?: string | null;
  isSubmitting?: boolean;
  onConfirm: (lossReason?: string) => Promise<void>;
}

export function LossReasonDialog({
  open,
  onOpenChange,
  targetStage,
  initialLossReason,
  isSubmitting = false,
  onConfirm,
}: LossReasonDialogProps) {
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (open) {
      setReason(initialLossReason ?? '');
    }
  }, [open, initialLossReason]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = reason.trim();
    await onConfirm(trimmed.length > 0 ? trimmed : undefined);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>
            Mark deal as {targetStage?.name ?? 'Closed Lost'}
          </DialogTitle>
          <DialogDescription>
            Optionally record why this opportunity was lost, or skip to move the deal immediately.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div className="space-y-1.5">
            <label htmlFor="deal-loss-reason" className="font-medium text-content">
              Loss reason (optional)
            </label>
            <textarea
              id="deal-loss-reason"
              name="lossReason"
              rows={3}
              maxLength={500}
              placeholder="e.g., Budget frozen, selected competitor, timing..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={isSubmitting}
              autoFocus
              className="flex w-full rounded border border-stroke bg-surface px-2.5 py-1.5 text-xs text-content placeholder:text-content-faint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSubmitting}
              onClick={() => void onConfirm(undefined)}
            >
              Skip &amp; mark lost
            </Button>
            <Button
              type="submit"
              size="sm"
              isLoading={isSubmitting}
              disabled={isSubmitting}
            >
              Save &amp; mark lost
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
