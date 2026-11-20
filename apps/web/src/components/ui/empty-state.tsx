import * as React from 'react';
import { AlertCircle, HelpCircle, LucideIcon } from 'lucide-react';
import { Button } from './button';
import { cn } from '../../lib/utils';

export interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
  variant?: 'default' | 'error';
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
  className,
  variant = 'default',
}: EmptyStateProps) {
  const DefaultIcon = variant === 'error' ? AlertCircle : HelpCircle;
  const RenderIcon = Icon || DefaultIcon;

  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center p-8 rounded-lg border border-dashed border-stroke bg-surface-subtle/50 my-4',
        variant === 'error' && 'border-danger/30 bg-danger-subtle/20',
        className,
      )}
    >
      <div
        className={cn(
          'flex h-10 w-10 items-center justify-center rounded-full bg-surface-muted mb-3',
          variant === 'error' && 'bg-danger-subtle text-danger',
        )}
      >
        <RenderIcon
          className={cn(
            'h-5 w-5 text-content-muted',
            variant === 'error' && 'text-danger',
          )}
        />
      </div>
      <h3 className="text-md font-semibold text-content">{title}</h3>
      <p className="text-xs text-content-muted max-w-sm mt-1 mb-4">{description}</p>
      {actionLabel && onAction && (
        <Button
          size="sm"
          variant={variant === 'error' ? 'outline' : 'secondary'}
          onClick={onAction}
        >
          {actionLabel}
        </Button>
      )}
    </div>
  );
}
