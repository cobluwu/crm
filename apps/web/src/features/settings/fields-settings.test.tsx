import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FieldsSettingsPage } from './FieldsSettingsPage';
import * as WorkspaceContext from '../workspaces/workspace-context';
import * as FieldsHook from '../fields/use-field-definitions';

vi.mock('../workspaces/workspace-context');
vi.mock('../fields/use-field-definitions');

describe('FieldsSettingsPage Component', () => {
  const mockFields = [
    {
      id: 'field-1',
      workspaceId: 'ws-1',
      object: 'person' as const,
      label: 'Custom Twitter',
      key: 'custom_twitter',
      type: 'text' as const,
      position: 0,
      options: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      archivedAt: null,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();

    type FieldsReturn = ReturnType<typeof FieldsHook.useFieldDefinitions>;

    vi.mocked(FieldsHook.useFieldDefinitions).mockReturnValue({
      data: mockFields,
      isLoading: false,
      error: null,
      createField: vi.fn() as unknown as FieldsReturn['createField'],
      updateField: vi.fn() as unknown as FieldsReturn['updateField'],
      archiveField: vi.fn() as unknown as FieldsReturn['archiveField'],
      reorderFields: vi.fn() as unknown as FieldsReturn['reorderFields'],
    } as unknown as FieldsReturn);
  });

  it('renders read-only view for plain members (no Add Field button, view-only note)', () => {
    vi.mocked(WorkspaceContext.useActiveWorkspace).mockReturnValue({
      workspace: { id: 'ws-1', name: 'Acme', slug: 'acme', role: 'member' } as unknown as ReturnType<typeof WorkspaceContext.useActiveWorkspace>['workspace'],
      role: 'member',
      isOwner: false,
      isAdmin: false,
      isMember: true,
    });

    render(<FieldsSettingsPage />);

    expect(screen.getByText('Custom Twitter')).toBeInTheDocument();
    // Plain members see view-only notice and cannot see "New custom field" button
    expect(screen.getByText(/view-only access/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /New custom field/i })).not.toBeInTheDocument();
    expect(screen.queryByTitle(/Edit field/i)).not.toBeInTheDocument();
  });

  it('renders admin/owner controls (New custom field button, Edit, Archive, Move Up/Down)', () => {
    vi.mocked(WorkspaceContext.useActiveWorkspace).mockReturnValue({
      workspace: { id: 'ws-1', name: 'Acme', slug: 'acme', role: 'admin' } as unknown as ReturnType<typeof WorkspaceContext.useActiveWorkspace>['workspace'],
      role: 'admin',
      isOwner: false,
      isAdmin: true,
      isMember: false,
    });

    render(<FieldsSettingsPage />);

    expect(screen.getByText('Custom Twitter')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /New custom field/i })).toBeInTheDocument();
    expect(screen.getByTitle(/Edit field/i)).toBeInTheDocument();
    expect(screen.getByTitle(/Archive field/i)).toBeInTheDocument();
    expect(screen.queryByText(/view-only access/i)).not.toBeInTheDocument();
  });
});
