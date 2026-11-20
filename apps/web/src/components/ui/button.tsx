import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { Loader2 } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'icon';
  isLoading?: boolean;
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = 'default',
      size = 'md',
      isLoading = false,
      asChild = false,
      disabled,
      children,
      ...props
    },
    ref,
  ) => {
    const Comp = asChild ? Slot : 'button';

    const baseStyles =
      'inline-flex items-center justify-center font-medium transition-colors select-none rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 disabled:pointer-events-none active:scale-[0.98]';

    const variantStyles = {
      default:
        'bg-accent text-white hover:bg-accent-hover shadow-sm border border-transparent',
      secondary:
        'bg-surface-muted text-content hover:bg-surface-hover border border-stroke',
      outline:
        'bg-surface text-content hover:bg-surface-hover border border-stroke hover:border-stroke-hover',
      ghost:
        'text-content-muted hover:text-content hover:bg-surface-hover',
      danger:
        'bg-danger text-white hover:bg-danger-hover border border-transparent shadow-sm',
    };

    const sizeStyles = {
      sm: 'h-7 px-2.5 text-xs gap-1.5',
      md: 'h-8 px-3 text-base gap-2',
      icon: 'h-8 w-8 text-base p-0',
    };

    return (
      <Comp
        ref={ref}
        disabled={disabled || isLoading}
        className={cn(baseStyles, variantStyles[variant], sizeStyles[size], className)}
        {...props}
      >
        {isLoading && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
        {children}
      </Comp>
    );
  },
);

Button.displayName = 'Button';
