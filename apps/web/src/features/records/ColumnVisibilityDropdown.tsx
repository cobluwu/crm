import React, { useEffect } from 'react';
import { Columns3 } from 'lucide-react';
import { Button } from '../../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';

export interface ColumnItem {
  id: string;
  label: string;
  isCustom?: boolean;
}

interface ColumnVisibilityDropdownProps {
  workspaceId: string;
  objectType: 'people' | 'companies' | 'deals';
  columns: ColumnItem[];
  visibility: Record<string, boolean>;
  onChange: (visibility: Record<string, boolean>) => void;
}

export function ColumnVisibilityDropdown({
  workspaceId,
  objectType,
  columns,
  visibility,
  onChange,
}: ColumnVisibilityDropdownProps) {
  const storageKey = `crm:columns:${workspaceId}:${objectType}`;

  // Load from localStorage on mount / workspace change
  useEffect(() => {
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored) {
        const parsed = JSON.parse(stored) as Record<string, boolean>;
        if (parsed && typeof parsed === 'object') {
          // Filter to only known columns
          const knownIds = new Set(columns.map((c) => c.id));
          const sanitized: Record<string, boolean> = {};
          for (const [k, v] of Object.entries(parsed)) {
            if (knownIds.has(k)) {
              sanitized[k] = Boolean(v);
            }
          }
          onChange({ ...visibility, ...sanitized });
        }
      }
    } catch {
      // Ignore localStorage errors
    }
  }, [workspaceId, objectType, columns.length]);

  const toggleColumn = (id: string, currentVisible: boolean) => {
    const updated = { ...visibility, [id]: !currentVisible };
    onChange(updated);
    try {
      localStorage.setItem(storageKey, JSON.stringify(updated));
    } catch {
      // Ignore quota / access errors
    }
  };

  const resetDefaults = () => {
    const defaults: Record<string, boolean> = {};
    columns.forEach((col) => {
      defaults[col.id] = true;
    });
    onChange(defaults);
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // Ignore
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs font-normal">
          <Columns3 className="h-3.5 w-3.5 text-content-muted" />
          <span>Columns</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52 max-h-80 overflow-y-auto">
        <DropdownMenuLabel className="text-[11px] font-semibold text-content-faint uppercase">
          Toggle Columns
        </DropdownMenuLabel>
        <DropdownMenuSeparator />

        {columns.map((col) => {
          const isVisible = visibility[col.id] !== false;
          return (
            <DropdownMenuCheckboxItem
              key={col.id}
              checked={isVisible}
              onCheckedChange={() => toggleColumn(col.id, isVisible)}
              className="text-xs"
            >
              <span>{col.label}</span>
              {col.isCustom && (
                <span className="ml-auto text-[10px] text-content-faint font-mono">custom</span>
              )}
            </DropdownMenuCheckboxItem>
          );
        })}

        <DropdownMenuSeparator />
        <button
          onClick={resetDefaults}
          className="w-full text-left px-2 py-1.5 text-xs text-accent hover:bg-surface-hover rounded"
        >
          Reset to default
        </button>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
