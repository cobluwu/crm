import React, { useEffect, useState } from 'react';
import { Command } from 'cmdk';
import { useNavigate } from 'react-router-dom';
import {
  Users,
  Building2,
  Settings,
  Shield,
  Plus,
  Sun,
  Moon,
  Laptop,
  LogOut,
  Layers,
} from 'lucide-react';
import { useAuth } from '../auth/auth-context';
import { useActiveWorkspace } from '../workspaces/workspace-context';
import { useTheme } from '../../lib/theme';
import { CreateWorkspaceDialog } from '../workspaces/CreateWorkspaceDialog';

interface CommandMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CommandMenu({ open, onOpenChange }: CommandMenuProps) {
  const { workspaces, logout } = useAuth();
  const { workspace } = useActiveWorkspace();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const [createWsOpen, setCreateWsOpen] = useState(false);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        onOpenChange(!open);
      }
      // Close the command menu on Escape when it is open.
      // We handle this at the document level (not inside cmdk) so it fires
      // even if no Command.Item has focus.
      if (e.key === 'Escape' && open) {
        e.preventDefault();
        onOpenChange(false);
      }
    };

    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, [open, onOpenChange]);

  const runCommand = (command: () => void) => {
    onOpenChange(false);
    command();
  };

  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs animate-in fade-in-0"
        onClick={() => onOpenChange(false)}
      >
        <div
          className="fixed left-[50%] top-[20%] z-50 w-full max-w-[520px] translate-x-[-50%] p-2"
          onClick={(e) => e.stopPropagation()}
        >
          <Command
            className="w-full rounded-lg border border-stroke bg-surface shadow-modal overflow-hidden text-content"
            loop
          >
            <div className="flex items-center border-b border-stroke px-3">
              <Command.Input
                className="w-full h-11 bg-transparent text-sm placeholder:text-content-faint outline-none"
                placeholder="Type a command or search..."
                autoFocus
              />
              <kbd className="rounded border border-stroke bg-surface-muted px-1.5 py-0.5 text-[10px] font-mono text-content-faint">
                ESC
              </kbd>
            </div>

            <Command.List className="max-h-[300px] overflow-y-auto p-1.5 text-xs">
              <Command.Empty className="p-4 text-center text-xs text-content-muted">
                No matching results found.
              </Command.Empty>

              <Command.Group heading="Navigation" className="px-1.5 py-1 text-[11px] font-medium text-content-faint uppercase tracking-wider">
                <Command.Item
                  onSelect={() => runCommand(() => navigate(`/w/${workspace.slug}/people`))}
                  className="flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer text-xs text-content hover:bg-surface-hover aria-selected:bg-surface-hover outline-none"
                >
                  <Users className="h-4 w-4 text-content-muted" />
                  <span>Go to People</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => runCommand(() => navigate(`/w/${workspace.slug}/companies`))}
                  className="flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer text-xs text-content hover:bg-surface-hover aria-selected:bg-surface-hover outline-none"
                >
                  <Building2 className="h-4 w-4 text-content-muted" />
                  <span>Go to Companies</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => runCommand(() => navigate(`/w/${workspace.slug}/settings/members`))}
                  className="flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer text-xs text-content hover:bg-surface-hover aria-selected:bg-surface-hover outline-none"
                >
                  <Shield className="h-4 w-4 text-content-muted" />
                  <span>Go to Members & Invitations</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => runCommand(() => navigate(`/w/${workspace.slug}/settings/workspace`))}
                  className="flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer text-xs text-content hover:bg-surface-hover aria-selected:bg-surface-hover outline-none"
                >
                  <Settings className="h-4 w-4 text-content-muted" />
                  <span>Go to Workspace Settings</span>
                </Command.Item>
              </Command.Group>

              <Command.Separator className="my-1 h-px bg-stroke" />

              <Command.Group heading="Switch Workspace" className="px-1.5 py-1 text-[11px] font-medium text-content-faint uppercase tracking-wider">
                {workspaces.map((ws) => (
                  <Command.Item
                    key={ws.id}
                    onSelect={() => runCommand(() => navigate(`/w/${ws.slug}/people`))}
                    className="flex items-center justify-between rounded px-2 py-1.5 cursor-pointer text-xs text-content hover:bg-surface-hover aria-selected:bg-surface-hover outline-none"
                  >
                    <div className="flex items-center gap-2">
                      <Layers className="h-4 w-4 text-content-muted" />
                      <span>{ws.name}</span>
                    </div>
                    {ws.id === workspace.id && (
                      <span className="text-[10px] text-accent font-medium">Active</span>
                    )}
                  </Command.Item>
                ))}
                <Command.Item
                  onSelect={() => runCommand(() => setCreateWsOpen(true))}
                  className="flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer text-xs text-accent hover:bg-accent-subtle aria-selected:bg-accent-subtle outline-none"
                >
                  <Plus className="h-4 w-4" />
                  <span>Create new workspace</span>
                </Command.Item>
              </Command.Group>

              <Command.Separator className="my-1 h-px bg-stroke" />

              <Command.Group heading="Preferences & Account" className="px-1.5 py-1 text-[11px] font-medium text-content-faint uppercase tracking-wider">
                <Command.Item
                  onSelect={() => runCommand(() => setTheme('light'))}
                  className="flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer text-xs text-content hover:bg-surface-hover aria-selected:bg-surface-hover outline-none"
                >
                  <Sun className="h-4 w-4 text-content-muted" />
                  <span>Theme: Light</span>
                  {theme === 'light' && <span className="ml-auto text-accent">✓</span>}
                </Command.Item>
                <Command.Item
                  onSelect={() => runCommand(() => setTheme('dark'))}
                  className="flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer text-xs text-content hover:bg-surface-hover aria-selected:bg-surface-hover outline-none"
                >
                  <Moon className="h-4 w-4 text-content-muted" />
                  <span>Theme: Dark</span>
                  {theme === 'dark' && <span className="ml-auto text-accent">✓</span>}
                </Command.Item>
                <Command.Item
                  onSelect={() => runCommand(() => setTheme('system'))}
                  className="flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer text-xs text-content hover:bg-surface-hover aria-selected:bg-surface-hover outline-none"
                >
                  <Laptop className="h-4 w-4 text-content-muted" />
                  <span>Theme: System</span>
                  {theme === 'system' && <span className="ml-auto text-accent">✓</span>}
                </Command.Item>
                <Command.Item
                  onSelect={() => runCommand(async () => {
                    await logout();
                    navigate('/login');
                  })}
                  className="flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer text-xs text-danger hover:bg-danger-subtle aria-selected:bg-danger-subtle outline-none"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign out</span>
                </Command.Item>
              </Command.Group>
            </Command.List>
          </Command>
        </div>
      </div>

      <CreateWorkspaceDialog
        open={createWsOpen}
        onOpenChange={setCreateWsOpen}
      />
    </>
  );
}
