import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  Building2,
  Briefcase,
  Settings,
  Shield,
  Sliders,
  GitBranch,
  ChevronDown,
  Plus,
  LogOut,
  Sun,
  Moon,
  Laptop,
  Check,
  PanelLeftClose,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { useAuth } from '../../features/auth/auth-context';
import { useActiveWorkspace } from '../../features/workspaces/workspace-context';
import { useTheme } from '../../lib/theme';
import { Avatar } from '../../components/ui/avatar';
import { Badge } from '../../components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '../../components/ui/tooltip';
import { CreateWorkspaceDialog } from '../../features/workspaces/CreateWorkspaceDialog';

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export function Sidebar({ collapsed, onToggleCollapse }: SidebarProps) {
  const { user, workspaces, logout } = useAuth();
  const { workspace, role } = useActiveWorkspace();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const [createWsOpen, setCreateWsOpen] = useState(false);

  const navItems = [
    {
      label: 'Dashboard',
      to: `/w/${workspace.slug}/dashboard`,
      icon: LayoutDashboard,
    },
    {
      label: 'People',
      to: `/w/${workspace.slug}/people`,
      icon: Users,
    },
    {
      label: 'Companies',
      to: `/w/${workspace.slug}/companies`,
      icon: Building2,
    },
    {
      label: 'Deals',
      to: `/w/${workspace.slug}/deals`,
      icon: Briefcase,
    },
  ];

  const settingsItems = [
    {
      label: 'Members',
      to: `/w/${workspace.slug}/settings/members`,
      icon: Shield,
    },
    {
      label: 'Fields',
      to: `/w/${workspace.slug}/settings/fields`,
      icon: Sliders,
    },
    {
      label: 'Pipelines',
      to: `/w/${workspace.slug}/settings/pipelines`,
      icon: GitBranch,
    },
    {
      label: 'Workspace',
      to: `/w/${workspace.slug}/settings/workspace`,
      icon: Settings,
    },
  ];

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <TooltipProvider delayDuration={150}>
      <aside
        className={cn(
          'flex flex-col border-r border-stroke bg-surface-subtle transition-[width] duration-200 ease-in-out select-none z-30 shrink-0 h-screen',
          collapsed ? 'w-[56px]' : 'w-[220px]',
        )}
      >
        {/* Workspace Switcher Header */}
        <div
          className={cn(
            'h-11 flex items-center border-b border-stroke',
            collapsed ? 'justify-center px-0' : 'px-2.5 justify-between',
          )}
        >
          {!collapsed ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-surface-hover transition-colors max-w-[170px] outline-none">
                  <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-accent text-[11px] font-bold text-white uppercase">
                    {workspace.name[0] || 'W'}
                  </div>
                  <span className="truncate text-xs font-semibold text-content">
                    {workspace.name}
                  </span>
                  <ChevronDown className="h-3 w-3 text-content-faint shrink-0" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56">
                <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
                {workspaces.map((ws) => (
                  <DropdownMenuItem
                    key={ws.id}
                    onClick={() => navigate(`/w/${ws.slug}/people`)}
                    className="flex items-center justify-between"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <div className="flex h-4 w-4 shrink-0 items-center justify-center rounded bg-surface-muted text-[10px] font-medium text-content">
                        {ws.name[0]}
                      </div>
                      <span className="truncate">{ws.name}</span>
                    </div>
                    {ws.id === workspace.id && (
                      <Check className="h-3.5 w-3.5 text-accent shrink-0 ml-2" />
                    )}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => setCreateWsOpen(true)}
                  className="text-accent gap-2"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Create workspace</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={() => onToggleCollapse()}
                  className="flex h-7 w-7 items-center justify-center rounded bg-accent text-xs font-bold text-white uppercase mx-auto"
                >
                  {workspace.name[0] || 'W'}
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">
                {workspace.name} ({role})
              </TooltipContent>
            </Tooltip>
          )}

          {!collapsed && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={onToggleCollapse}
                  className="p-1 rounded text-content-faint hover:text-content hover:bg-surface-hover"
                >
                  <PanelLeftClose className="h-3.5 w-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">Collapse sidebar</TooltipContent>
            </Tooltip>
          )}
        </div>

        {/* Navigation Items */}
        <div
          className={cn(
            'flex-1 overflow-y-auto py-3 space-y-4',
            collapsed ? 'px-1.5 flex flex-col items-center' : 'px-2',
          )}
        >
          <div
            className={cn(
              'space-y-0.5',
              collapsed ? 'flex flex-col items-center border-transparent w-full' : 'w-full',
            )}
          >
            {!collapsed && (
              <div className="px-2 py-1 text-[11px] font-medium text-content-faint uppercase tracking-wider">
                Records
              </div>
            )}
            {navItems.map((item) => {
              const Icon = item.icon;
              const link = (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center rounded text-xs font-medium transition-colors',
                      collapsed
                        ? 'h-9 w-9 justify-center px-0'
                        : 'gap-2.5 px-2 py-1.5',
                      isActive
                        ? 'bg-surface text-content font-semibold shadow-xs border border-stroke'
                        : 'text-content-muted hover:bg-surface-hover hover:text-content border border-transparent',
                    )
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!collapsed && <span>{item.label}</span>}
                </NavLink>
              );

              return collapsed ? (
                <Tooltip key={item.to}>
                  <TooltipTrigger asChild>{link}</TooltipTrigger>
                  <TooltipContent side="right">{item.label}</TooltipContent>
                </Tooltip>
              ) : (
                link
              );
            })}
          </div>

          <div
            className={cn(
              'space-y-0.5',
              collapsed ? 'flex flex-col items-center border-transparent w-full' : 'w-full',
            )}
          >
            {!collapsed && (
              <div className="px-2 py-1 text-[11px] font-medium text-content-faint uppercase tracking-wider">
                Workspace
              </div>
            )}
            {settingsItems.map((item) => {
              const Icon = item.icon;
              const link = (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center rounded text-xs font-medium transition-colors',
                      collapsed
                        ? 'h-9 w-9 justify-center px-0'
                        : 'gap-2.5 px-2 py-1.5',
                      isActive
                        ? 'bg-surface text-content font-semibold shadow-xs border border-stroke'
                        : 'text-content-muted hover:bg-surface-hover hover:text-content border border-transparent',
                    )
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!collapsed && <span>{item.label}</span>}
                </NavLink>
              );

              return collapsed ? (
                <Tooltip key={item.to}>
                  <TooltipTrigger asChild>{link}</TooltipTrigger>
                  <TooltipContent side="right">{item.label}</TooltipContent>
                </Tooltip>
              ) : (
                link
              );
            })}
          </div>
        </div>

        {/* User Menu Footer */}
        <div className={cn('border-t border-stroke', collapsed ? 'p-2 flex justify-center' : 'p-2')}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className={cn(
                  'flex items-center rounded transition-colors outline-none text-left',
                  collapsed
                    ? 'h-9 w-9 justify-center p-0 hover:bg-surface-hover'
                    : 'gap-2 w-full p-1.5 hover:bg-surface-hover',
                )}
              >
                <Avatar name={user?.name} size="sm" />
                {!collapsed && (
                  <div className="flex-1 truncate">
                    <p className="truncate text-xs font-medium text-content">
                      {user?.name}
                    </p>
                    <p className="truncate text-[11px] text-content-faint">
                      {user?.email}
                    </p>
                  </div>
                )}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <div className="px-2 py-1.5">
                <p className="text-xs font-semibold text-content">{user?.name}</p>
                <p className="text-[11px] text-content-muted truncate">{user?.email}</p>
                <div className="mt-1">
                  <Badge variant={role}>{role}</Badge>
                </div>
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Theme</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => setTheme('light')}>
                <Sun className="h-3.5 w-3.5 text-content-muted" />
                <span>Light</span>
                {theme === 'light' && <Check className="ml-auto h-3 w-3 text-accent" />}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTheme('dark')}>
                <Moon className="h-3.5 w-3.5 text-content-muted" />
                <span>Dark</span>
                {theme === 'dark' && <Check className="ml-auto h-3 w-3 text-accent" />}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTheme('system')}>
                <Laptop className="h-3.5 w-3.5 text-content-muted" />
                <span>System</span>
                {theme === 'system' && <Check className="ml-auto h-3 w-3 text-accent" />}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={handleLogout} variant="danger">
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign out</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </aside>

      <CreateWorkspaceDialog
        open={createWsOpen}
        onOpenChange={setCreateWsOpen}
      />
    </TooltipProvider>
  );
}
