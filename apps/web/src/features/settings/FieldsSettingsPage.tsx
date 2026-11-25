import React, { useState } from 'react';
import {
  Sliders,
  Plus,
  ArrowUp,
  ArrowDown,
  Archive,
  Edit2,
  X,
  Lock,
} from 'lucide-react';
import { useActiveWorkspace } from '../workspaces/workspace-context';
import { useFieldDefinitions } from '../fields/use-field-definitions';
import {
  FieldObjectType,
  FieldType,
  FieldDefinitionResponse,
} from '@crm/shared';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Badge } from '../../components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '../../components/ui/dialog';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { Skeleton } from '../../components/ui/skeleton';
import { EmptyState } from '../../components/ui/empty-state';

const FIELD_TYPES: { value: FieldType; label: string }[] = [
  { value: 'text', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'boolean', label: 'Boolean (Yes/No)' },
  { value: 'date', label: 'Date' },
  { value: 'select', label: 'Select (Dropdown)' },
  { value: 'multi_select', label: 'Multi-Select' },
  { value: 'url', label: 'URL' },
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone' },
  { value: 'currency', label: 'Currency' },
];

export function FieldsSettingsPage() {
  const { workspace, isAdmin, isOwner } = useActiveWorkspace();
  const canEdit = isAdmin || isOwner;

  const [activeTab, setActiveTab] = useState<FieldObjectType>('person');
  const [includeArchived, setIncludeArchived] = useState(false);

  const {
    data: fields = [],
    isLoading,
    createField,
    updateField,
    archiveField,
    reorderFields,
    isMutating,
  } = useFieldDefinitions(workspace.id, activeTab, includeArchived);

  // Dialog states
  const [createOpen, setCreateOpen] = useState(false);
  const [editField, setEditField] = useState<FieldDefinitionResponse | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<FieldDefinitionResponse | null>(null);

  // New field form state
  const [newLabel, setNewLabel] = useState('');
  const [newKey, setNewKey] = useState('');
  const [newType, setNewType] = useState<FieldType>('text');
  const [newOptions, setNewOptions] = useState<string[]>(['Option 1', 'Option 2']);
  const [optionInput, setOptionInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Edit field form state
  const [editLabel, setEditLabel] = useState('');
  const [editOptions, setEditOptions] = useState<string[]>([]);
  const [editOptionInput, setEditOptionInput] = useState('');

  const resetCreateForm = () => {
    setNewLabel('');
    setNewKey('');
    setNewType('text');
    setNewOptions(['Option 1', 'Option 2']);
    setOptionInput('');
    setFormError(null);
  };

  const handleOpenCreate = () => {
    resetCreateForm();
    setCreateOpen(true);
  };

  const handleLabelChange = (val: string) => {
    setNewLabel(val);
    // Auto-derive key if user hasn't manually edited key or key matches slug of previous label
    const slug = val
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    setNewKey(slug);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedKey = newKey.trim();
    if (!trimmedKey) {
      setFormError('Key is required');
      return;
    }
    if (!/^[a-z][a-z0-9_]*$/.test(trimmedKey)) {
      setFormError('Key must start with a lowercase letter and contain only letters, numbers, and underscores');
      return;
    }
    if (newType === 'select' || newType === 'multi_select') {
      if (newOptions.length === 0) {
        setFormError('At least one option is required for select fields');
        return;
      }
    }

    try {
      await createField({
        object: activeTab,
        key: trimmedKey,
        label: newLabel.trim() || trimmedKey,
        type: newType,
        options: (newType === 'select' || newType === 'multi_select') ? newOptions : undefined,
      });
      setCreateOpen(false);
      resetCreateForm();
    } catch (err: unknown) {
      const error = err as { message?: string };
      setFormError(error.message || 'Failed to create field');
    }
  };

  const handleOpenEdit = (field: FieldDefinitionResponse) => {
    setEditField(field);
    setEditLabel(field.label);
    setEditOptions(Array.isArray(field.options) ? (field.options as string[]) : []);
    setEditOptionInput('');
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editField) return;

    try {
      await updateField({
        id: editField.id,
        input: {
          label: editLabel.trim() || editField.label,
          options: (editField.type === 'select' || editField.type === 'multi_select')
            ? editOptions
            : undefined,
        },
      });
      setEditField(null);
    } catch {
      // Toast handles error display
    }
  };

  const handleMove = async (index: number, direction: 'up' | 'down') => {
    const activeFields = fields.filter((f) => !f.archivedAt);
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= activeFields.length) return;

    const newOrder = [...activeFields];
    const temp = newOrder[index]!;
    newOrder[index] = newOrder[targetIndex]!;
    newOrder[targetIndex] = temp;

    await reorderFields(newOrder.map((f) => f.id));
  };

  const handleArchiveConfirm = async () => {
    if (!archiveTarget) return;
    try {
      await archiveField(archiveTarget.id);
      setArchiveTarget(null);
    } catch {
      // Toast handles error
    }
  };

  const activeFields = fields.filter((f) => !f.archivedAt);
  const archivedFields = fields.filter((f) => Boolean(f.archivedAt));

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold text-content">Custom Fields</h1>
          <p className="text-xs text-content-muted mt-0.5">
            Configure custom attributes for contacts and companies in this workspace.
          </p>
        </div>

        {canEdit && (
          <Button size="sm" onClick={handleOpenCreate} className="gap-1.5 shrink-0">
            <Plus className="h-3.5 w-3.5" />
            <span>New custom field</span>
          </Button>
        )}
      </div>

      {!canEdit && (
        <div className="flex items-center gap-2 rounded border border-stroke bg-surface-subtle p-3 text-xs text-content-muted">
          <Lock className="h-4 w-4 shrink-0 text-content-faint" />
          <span>You have view-only access. Only workspace admins and owners can add or modify custom fields.</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center justify-between border-b border-stroke pb-px">
        <div className="flex gap-2">
          <button
            onClick={() => setActiveTab('person')}
            className={`px-3 py-1.5 text-xs font-medium border-b-2 transition-colors ${
              activeTab === 'person'
                ? 'border-accent text-accent'
                : 'border-transparent text-content-muted hover:text-content'
            }`}
          >
            People Fields
          </button>
          <button
            onClick={() => setActiveTab('company')}
            className={`px-3 py-1.5 text-xs font-medium border-b-2 transition-colors ${
              activeTab === 'company'
                ? 'border-accent text-accent'
                : 'border-transparent text-content-muted hover:text-content'
            }`}
          >
            Company Fields
          </button>
        </div>

        <label className="flex items-center gap-2 text-xs text-content-muted cursor-pointer select-none">
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={(e) => setIncludeArchived(e.target.checked)}
            className="rounded border-stroke accent-accent"
          />
          <span>Show archived</span>
        </label>
      </div>

      {/* Field List */}
      {isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-10 w-full rounded" />
          <Skeleton className="h-10 w-full rounded" />
          <Skeleton className="h-10 w-full rounded" />
        </div>
      ) : activeFields.length === 0 && (!includeArchived || archivedFields.length === 0) ? (
        <EmptyState
          icon={Sliders}
          title="No custom fields yet"
          description={`Create custom fields for ${activeTab === 'person' ? 'people' : 'companies'} to track tailored attributes.`}
          actionLabel={canEdit ? 'Add first field' : undefined}
          onAction={canEdit ? handleOpenCreate : undefined}
        />
      ) : (
        <div className="rounded border border-stroke bg-surface overflow-hidden">
          <div className="divide-y divide-stroke">
            {activeFields.map((field, idx) => (
              <div
                key={field.id}
                className="flex items-center justify-between px-4 py-2.5 hover:bg-surface-subtle transition-colors text-xs"
              >
                <div className="flex items-center gap-3">
                  {canEdit && (
                    <div className="flex flex-col gap-0.5 text-content-faint">
                      <button
                        onClick={() => handleMove(idx, 'up')}
                        disabled={idx === 0 || isMutating}
                        title="Move up"
                        className="p-0.5 hover:text-content disabled:opacity-20 disabled:cursor-not-allowed"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        onClick={() => handleMove(idx, 'down')}
                        disabled={idx === activeFields.length - 1 || isMutating}
                        title="Move down"
                        className="p-0.5 hover:text-content disabled:opacity-20 disabled:cursor-not-allowed"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                    </div>
                  )}

                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-content">{field.label}</span>
                      <code className="text-[11px] font-mono text-content-muted bg-surface-muted px-1.5 py-0.5 rounded border border-stroke">
                        {field.key}
                      </code>
                    </div>
                    {Array.isArray(field.options) && field.options.length > 0 && (
                      <div className="flex items-center gap-1 mt-1 flex-wrap">
                        {(field.options as string[]).slice(0, 5).map((opt) => (
                          <span
                            key={opt}
                            className="text-[10px] bg-surface-muted text-content-muted px-1.5 py-0.2 rounded"
                          >
                            {opt}
                          </span>
                        ))}
                        {(field.options as string[]).length > 5 && (
                          <span className="text-[10px] text-content-faint">
                            +{(field.options as string[]).length - 5} more
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <Badge variant="default" className="capitalize text-[11px]">
                    {field.type.replace('_', ' ')}
                  </Badge>

                  {canEdit && (
                    <div className="flex items-center gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => handleOpenEdit(field)}
                        className="h-7 w-7 text-content-muted hover:text-content"
                        title="Edit field label & options"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => setArchiveTarget(field)}
                        className="h-7 w-7 text-content-muted hover:text-danger"
                        title="Archive field"
                      >
                        <Archive className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            ))}

            {/* Archived Section */}
            {includeArchived && archivedFields.length > 0 && (
              <>
                <div className="px-4 py-2 bg-surface-muted text-[11px] font-semibold text-content-faint uppercase tracking-wider">
                  Archived Fields ({archivedFields.length})
                </div>
                {archivedFields.map((field) => (
                  <div
                    key={field.id}
                    className="flex items-center justify-between px-4 py-2.5 bg-surface-subtle/50 text-xs text-content-muted opacity-75"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-medium line-through">{field.label}</span>
                      <code className="text-[11px] font-mono text-content-faint bg-surface-muted px-1.5 py-0.5 rounded">
                        {field.key}
                      </code>
                    </div>
                    <Badge variant="default" className="text-[10px] opacity-60">
                      Archived
                    </Badge>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      )}

      {/* Create Field Modal */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>New Custom Field</DialogTitle>
            <DialogDescription>
              Add a new custom attribute for {activeTab === 'person' ? 'people' : 'companies'}.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateSubmit} className="space-y-4 py-2">
            {formError && (
              <div className="rounded border border-danger/40 bg-danger/10 p-2.5 text-xs text-danger font-medium">
                {formError}
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-medium text-content">Label</label>
              <Input
                placeholder="e.g. Lead Score"
                value={newLabel}
                onChange={(e) => handleLabelChange(e.target.value)}
                required
                autoFocus
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-content">
                Field Key <span className="text-content-faint font-normal">(slug, immutable)</span>
              </label>
              <Input
                placeholder="e.g. lead_score"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                required
              />
              <p className="text-[11px] text-content-faint">
                Lowercase letters, numbers and underscores. Used in filters and API payloads.
              </p>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-content">Data Type</label>
              <select
                value={newType}
                onChange={(e) => setNewType(e.target.value as FieldType)}
                className="w-full h-8 rounded border border-stroke bg-surface px-2.5 text-xs text-content outline-none focus:border-accent"
              >
                {FIELD_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            {(newType === 'select' || newType === 'multi_select') && (
              <div className="space-y-2 rounded border border-stroke p-3 bg-surface-subtle">
                <label className="text-xs font-medium text-content">Dropdown Options</label>
                <div className="flex gap-2">
                  <Input
                    placeholder="Add option..."
                    value={optionInput}
                    onChange={(e) => setOptionInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (optionInput.trim() && !newOptions.includes(optionInput.trim())) {
                          setNewOptions([...newOptions, optionInput.trim()]);
                          setOptionInput('');
                        }
                      }
                    }}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      if (optionInput.trim() && !newOptions.includes(optionInput.trim())) {
                        setNewOptions([...newOptions, optionInput.trim()]);
                        setOptionInput('');
                      }
                    }}
                  >
                    Add
                  </Button>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {newOptions.map((opt) => (
                    <span
                      key={opt}
                      className="inline-flex items-center gap-1 bg-surface border border-stroke rounded px-2 py-0.5 text-xs text-content"
                    >
                      {opt}
                      <button
                        type="button"
                        onClick={() => setNewOptions(newOptions.filter((o) => o !== opt))}
                        className="text-content-faint hover:text-danger"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isMutating}>
                Create Field
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Field Modal */}
      <Dialog open={Boolean(editField)} onOpenChange={(open) => !open && setEditField(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit Field</DialogTitle>
            <DialogDescription>
              Update label and select options for <span className="font-mono">{editField?.key}</span>.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleEditSubmit} className="space-y-4 py-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-content">Label</label>
              <Input
                value={editLabel}
                onChange={(e) => setEditLabel(e.target.value)}
                required
                autoFocus
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-content text-content-muted">Type</label>
              <Input value={editField?.type || ''} disabled className="opacity-60 capitalize" />
              <p className="text-[11px] text-content-faint">
                Field types cannot be altered after creation.
              </p>
            </div>

            {(editField?.type === 'select' || editField?.type === 'multi_select') && (
              <div className="space-y-2 rounded border border-stroke p-3 bg-surface-subtle">
                <label className="text-xs font-medium text-content">Dropdown Options</label>
                <div className="flex gap-2">
                  <Input
                    placeholder="Add option..."
                    value={editOptionInput}
                    onChange={(e) => setEditOptionInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (editOptionInput.trim() && !editOptions.includes(editOptionInput.trim())) {
                          setEditOptions([...editOptions, editOptionInput.trim()]);
                          setEditOptionInput('');
                        }
                      }
                    }}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      if (editOptionInput.trim() && !editOptions.includes(editOptionInput.trim())) {
                        setEditOptions([...editOptions, editOptionInput.trim()]);
                        setEditOptionInput('');
                      }
                    }}
                  >
                    Add
                  </Button>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {editOptions.map((opt) => (
                    <span
                      key={opt}
                      className="inline-flex items-center gap-1 bg-surface border border-stroke rounded px-2 py-0.5 text-xs text-content"
                    >
                      {opt}
                      <button
                        type="button"
                        onClick={() => setEditOptions(editOptions.filter((o) => o !== opt))}
                        className="text-content-faint hover:text-danger"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditField(null)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isMutating}>
                Save Changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Archive Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onOpenChange={(open) => !open && setArchiveTarget(null)}
        title="Archive Custom Field"
        description={`Are you sure you want to archive "${archiveTarget?.label}"? It will no longer appear in views or create forms, but existing record data is preserved.`}
        confirmLabel="Archive Field"
        variant="danger"
        onConfirm={handleArchiveConfirm}
      />
    </div>
  );
}
