import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { PanelLeft, Search } from 'lucide-react';
import { useActiveWorkspace } from '../../features/workspaces/workspace-context';
import { useDealBreadcrumbName } from '../../features/deals/use-deal-detail';

interface TopbarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  onOpenCommandMenu: () => void;
}

interface BreadcrumbSegment {
  label: string;
  to?: string;
}

export function Topbar({
  collapsed,
  onToggleCollapse,
  onOpenCommandMenu,
}: TopbarProps) {
  const { workspace } = useActiveWorkspace();
  const location = useLocation();

  // Compute breadcrumbs from current pathname
  const pathParts = location.pathname.split('/').filter(Boolean);
  const isDealDetailRoute =
    pathParts[0] === 'w' &&
    pathParts[2] === 'deals' &&
    Boolean(pathParts[3]);
  const dealIdFromPath = isDealDetailRoute ? pathParts[3] : undefined;
  const cachedDealName = useDealBreadcrumbName(workspace.id, dealIdFromPath);

  const crumbs: BreadcrumbSegment[] = [{ label: workspace.name }];

  if (isDealDetailRoute) {
    crumbs.push({ label: 'Deals', to: `/w/${workspace.slug}/deals` });
    crumbs.push({ label: cachedDealName ?? 'Deal' });
  } else if (pathParts.length > 2) {
    for (let i = 2; i < pathParts.length; i++) {
      const part = pathParts[i]!;
      crumbs.push({ label: part.charAt(0).toUpperCase() + part.slice(1) });
    }
  }

  const isMac =
    typeof window !== 'undefined' &&
    /Mac|iPod|iPhone|iPad/.test(navigator.userAgent);

  return (
    <header className="h-11 border-b border-stroke bg-surface px-4 flex items-center justify-between z-20 shrink-0">
      <div className="flex items-center gap-3">
        {collapsed && (
          <button
            onClick={onToggleCollapse}
            className="p-1 rounded text-content-faint hover:text-content hover:bg-surface-hover transition-colors"
            title="Expand sidebar"
          >
            <PanelLeft className="h-4 w-4" />
          </button>
        )}

        <nav aria-label="Breadcrumb" className="flex items-center text-xs">
          {crumbs.map((crumb, idx) => {
            const isLast = idx === crumbs.length - 1;
            return (
              <React.Fragment key={`${idx}-${crumb.label}`}>
                {idx > 0 && (
                  <span className="mx-2 text-content-faint select-none">/</span>
                )}
                {crumb.to && !isLast ? (
                  <Link
                    to={crumb.to}
                    className="text-content-muted hover:text-content hover:underline transition-colors"
                  >
                    {crumb.label}
                  </Link>
                ) : (
                  <span
                    className={
                      isLast
                        ? 'font-medium text-content truncate max-w-[260px]'
                        : 'text-content-muted'
                    }
                  >
                    {crumb.label}
                  </span>
                )}
              </React.Fragment>
            );
          })}
        </nav>
      </div>

      <div className="flex items-center gap-2">
        <button
          onClick={onOpenCommandMenu}
          className="flex items-center gap-2 h-7 px-2.5 rounded border border-stroke bg-surface-subtle hover:bg-surface-hover text-content-muted hover:text-content transition-colors text-xs"
        >
          <Search className="h-3.5 w-3.5 text-content-faint" />
          <span className="text-[11px]">Search or command...</span>
          <kbd className="rounded border border-stroke bg-surface px-1 text-[10px] font-mono text-content-faint">
            {isMac ? '⌘K' : 'Ctrl+K'}
          </kbd>
        </button>
      </div>
    </header>
  );
}
