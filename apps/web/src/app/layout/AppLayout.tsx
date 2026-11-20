import React, { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { CommandMenu } from '../../features/command-menu/CommandMenu';
import { WorkspaceProvider } from '../../features/workspaces/workspace-context';

export function AppLayout() {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('crm_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const [commandMenuOpen, setCommandMenuOpen] = useState(false);

  const toggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('crm_sidebar_collapsed', String(next));
      } catch {
        // Ignore
      }
      return next;
    });
  };

  return (
    <WorkspaceProvider>
      <div className="flex h-screen w-screen overflow-hidden bg-surface">
        <Sidebar collapsed={collapsed} onToggleCollapse={toggleCollapse} />
        <div className="flex flex-1 flex-col overflow-hidden">
          <Topbar
            collapsed={collapsed}
            onToggleCollapse={toggleCollapse}
            onOpenCommandMenu={() => setCommandMenuOpen(true)}
          />
          <main className="flex-1 overflow-y-auto bg-surface p-6">
            <Outlet />
          </main>
        </div>
        <CommandMenu
          open={commandMenuOpen}
          onOpenChange={setCommandMenuOpen}
        />
      </div>
    </WorkspaceProvider>
  );
}
