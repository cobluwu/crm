import React, { useEffect, useState } from 'react';
import { Command } from 'cmdk';
import { useNavigate } from 'react-router-dom';
import {
  Users,
  Building2,
  Briefcase,
  Settings,
  Shield,
  Plus,
  Sun,
  Moon,
  Laptop,
  LogOut,
  Layers,
  Sliders,
  GitBranch,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../auth/auth-context';
import { useActiveWorkspace } from '../workspaces/workspace-context';
import { useTheme } from '../../lib/theme';
import { CreateWorkspaceDialog } from '../workspaces/CreateWorkspaceDialog';
import { CreatePersonDialog } from '../people/CreatePersonDialog';
import { CreateCompanyDialog } from '../companies/CreateCompanyDialog';
import { CreateDealDialog } from '../deals/CreateDealDialog';
import { api, apiEndpoints } from '../../lib/api-client';
import { PersonResponse, CompanyResponse, PaginatedResponse } from '@crm/shared';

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
  const [createPersonOpen, setCreatePersonOpen] = useState(false);
  const [createCompanyOpen, setCreateCompanyOpen] = useState(false);
  const [createDealOpen, setCreateDealOpen] = useState(false);

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [peopleResults, setPeopleResults] = useState<PersonResponse[]>([]);
  const [companyResults, setCompanyResults] = useState<CompanyResponse[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        onOpenChange(!open);
      }
      if (e.key === 'Escape' && open) {
        e.preventDefault();
        onOpenChange(false);
      }
    };

    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, [open, onOpenChange]);

  // Live record search across people & companies
  useEffect(() => {
    if (!open || !searchQuery.trim() || searchQuery.trim().length < 2) {
      setPeopleResults([]);
      setCompanyResults([]);
      setSearching(false);
      return;
    }

    const timer = setTimeout(async () => {
      if (!workspace?.id) return;
      setSearching(true);
      const encoded = encodeURIComponent(searchQuery.trim());
      try {
        const [peopleRes, compRes] = await Promise.all([
          api.get<PaginatedResponse<PersonResponse>>(
            apiEndpoints.people.list(workspace.id, `limit=5&search=${encoded}`),
          ),
          api.get<PaginatedResponse<CompanyResponse>>(
            apiEndpoints.companies.list(workspace.id, `limit=5&search=${encoded}`),
          ),
        ]);
        setPeopleResults(peopleRes.data);
        setCompanyResults(compRes.data);
      } catch {
        // Ignore search fetch errors
      } finally {
        setSearching(false);
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [open, searchQuery, workspace?.id]);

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
          className="fixed left-[50%] top-[15%] z-50 w-full max-w-[540px] translate-x-[-50%] p-2"
          onClick={(e) => e.stopPropagation()}
        >
          <Command
            className="w-full rounded-lg border border-stroke bg-surface shadow-modal overflow-hidden text-content"
            loop
          >
            <div className="flex items-center border-b border-stroke px-3">
              <Command.Input
                value={searchQuery}
                onValueChange={setSearchQuery}
                className="w-full h-11 bg-transparent text-sm placeholder:text-content-faint outline-none"
                placeholder="Type a command or search records..."
                autoFocus
              />
              <kbd className="rounded border border-stroke bg-surface-muted px-1.5 py-0.5 text-[10px] font-mono text-content-faint">
                ESC
              </kbd>
            </div>

            <Command.List className="max-h-[340px] overflow-y-auto p-1.5 text-xs">
              <Command.Empty className="p-4 text-center text-xs text-content-muted">
                {searching ? 'Searching records...' : 'No matching results found.'}
              </Command.Empty>

              {/* Record Search Results: People */}
              {peopleResults.length > 0 && (
                <Command.Group heading="People" className="px-1.5 py-1 text-[11px] font-medium text-content-faint uppercase tracking-wider">
                  {peopleResults.map((p) => (
                    <Command.Item
                      key={p.id}
                      onSelect={() =>
                        runCommand(() => navigate(`/w/${workspace.slug}/people/${p.id}`))
                      }
                      className="flex items-center justify-between rounded px-2 py-1.5 cursor-pointer text-xs text-content hover:bg-surface-hover aria-selected:bg-surface-hover outline-none"
                    >
                      <div className="flex items-center gap-2">
                        <Users className="h-4 w-4 text-content-muted" />
                        <span className="font-medium">
                          {p.firstName} {p.lastName || ''}
                        </span>
                        {p.email && (
                          <span className="text-[11px] text-content-faint">({p.email})</span>
                        )}
                      </div>
                      {p.company && (
                        <span className="text-[10px] bg-surface-muted text-content-muted px-1.5 py-0.5 rounded">
                          {p.company.name}
                        </span>
                      )}
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              {/* Record Search Results: Companies */}
              {companyResults.length > 0 && (
                <Command.Group heading="Companies" className="px-1.5 py-1 text-[11px] font-medium text-content-faint uppercase tracking-wider">
                  {companyResults.map((c) => (
                    <Command.Item
                      key={c.id}
                      onSelect={() =>
                        runCommand(() => navigate(`/w/${workspace.slug}/companies/${c.id}`))
                      }
                      className="flex items-center justify-between rounded px-2 py-1.5 cursor-pointer text-xs text-content hover:bg-surface-hover aria-selected:bg-surface-hover outline-none"
                    >
                      <div className="flex items-center gap-2">
                        <Building2 className="h-4 w-4 text-content-muted" />
                        <span className="font-medium">{c.name}</span>
                        {c.domain && (
                          <span className="text-[11px] text-content-faint font-mono">
                            ({c.domain})
                          </span>
                        )}
                      </div>
                      {c.city && (
                        <span className="text-[10px] text-content-faint">{c.city}</span>
                      )}
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              {(peopleResults.length > 0 || companyResults.length > 0) && (
                <Command.Separator className="my-1 h-px bg-stroke" />
              )}

              {/* Quick Actions */}
              <Command.Group heading="Actions" className="px-1.5 py-1 text-[11px] font-medium text-content-faint uppercase tracking-wider">
                <Command.Item
                  onSelect={() => runCommand(() => setCreatePersonOpen(true))}
                  className="flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer text-xs text-accent hover:bg-accent-subtle aria-selected:bg-accent-subtle outline-none"
                >
                  <UserPlus className="h-4 w-4" />
                  <span>Create person</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => runCommand(() => setCreateCompanyOpen(true))}
                  className="flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer text-xs text-accent hover:bg-accent-subtle aria-selected:bg-accent-subtle outline-none"
                >
                  <Plus className="h-4 w-4" />
                  <span>Create company</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => runCommand(() => setCreateDealOpen(true))}
                  className="flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer text-xs text-accent hover:bg-accent-subtle aria-selected:bg-accent-subtle outline-none"
                >
                  <Plus className="h-4 w-4" />
                  <span>Create deal</span>
                </Command.Item>
              </Command.Group>

              <Command.Separator className="my-1 h-px bg-stroke" />

              {/* Navigation */}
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
                  onSelect={() => runCommand(() => navigate(`/w/${workspace.slug}/deals`))}
                  className="flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer text-xs text-content hover:bg-surface-hover aria-selected:bg-surface-hover outline-none"
                >
                  <Briefcase className="h-4 w-4 text-content-muted" />
                  <span>Go to Deals</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => runCommand(() => navigate(`/w/${workspace.slug}/settings/members`))}
                  className="flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer text-xs text-content hover:bg-surface-hover aria-selected:bg-surface-hover outline-none"
                >
                  <Shield className="h-4 w-4 text-content-muted" />
                  <span>Go to Members & Invitations</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => runCommand(() => navigate(`/w/${workspace.slug}/settings/fields`))}
                  className="flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer text-xs text-content hover:bg-surface-hover aria-selected:bg-surface-hover outline-none"
                >
                  <Sliders className="h-4 w-4 text-content-muted" />
                  <span>Go to Custom Fields</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => runCommand(() => navigate(`/w/${workspace.slug}/settings/pipelines`))}
                  className="flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer text-xs text-content hover:bg-surface-hover aria-selected:bg-surface-hover outline-none"
                >
                  <GitBranch className="h-4 w-4 text-content-muted" />
                  <span>Go to Pipelines</span>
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

              {/* Workspace Switcher */}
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

              {/* Preferences */}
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
      <CreatePersonDialog
        open={createPersonOpen}
        onOpenChange={setCreatePersonOpen}
      />
      <CreateCompanyDialog
        open={createCompanyOpen}
        onOpenChange={setCreateCompanyOpen}
      />
      <CreateDealDialog
        open={createDealOpen}
        onOpenChange={setCreateDealOpen}
      />
    </>
  );
}
