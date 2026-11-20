import React from 'react';
import { Users, UserPlus } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { EmptyState } from '../../components/ui/empty-state';

export function PeoplePage() {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold text-content">People</h1>
          <p className="text-xs text-content-muted mt-0.5">
            Manage your customer contacts and leads.
          </p>
        </div>

        <Button size="sm" className="gap-1.5" disabled>
          <UserPlus className="h-3.5 w-3.5" />
          <span>New person</span>
        </Button>
      </div>

      <EmptyState
        icon={Users}
        title="No people yet"
        description="People management with custom fields, virtualized tables, and inline editing will be activated in Milestone 1E."
      />
    </div>
  );
}
