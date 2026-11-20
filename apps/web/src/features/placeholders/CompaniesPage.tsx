import React from 'react';
import { Building2, Plus } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { EmptyState } from '../../components/ui/empty-state';

export function CompaniesPage() {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold text-content">Companies</h1>
          <p className="text-xs text-content-muted mt-0.5">
            Organize accounts, companies, and organizations.
          </p>
        </div>

        <Button size="sm" className="gap-1.5" disabled>
          <Plus className="h-3.5 w-3.5" />
          <span>New company</span>
        </Button>
      </div>

      <EmptyState
        icon={Building2}
        title="No companies yet"
        description="Company directories, domain tracking, and company profiles will be activated in Milestone 1E."
      />
    </div>
  );
}
