import React, { useEffect, useState } from 'react';
import { FileText, Pencil, Trash2 } from 'lucide-react';
import { ActivityEntityType, NoteResponse } from '@crm/shared';
import { Button } from '../../components/ui/button';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { Skeleton } from '../../components/ui/skeleton';
import { useOptionalAuth } from '../auth/auth-context';
import { useActiveWorkspace } from '../workspaces/workspace-context';
import { useWorkspaceMembersLookup } from '../deals/use-deal-detail';
import { useNoteMutations, useNotes } from './use-notes';

interface RecordNotesPanelProps {
  workspaceId: string;
  entityType: ActivityEntityType;
  entityId: string;
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function RecordNotesPanel({
  workspaceId,
  entityType,
  entityId,
}: RecordNotesPanelProps) {
  const auth = useOptionalAuth();
  const user = auth?.user ?? null;
  const { workspace } = useActiveWorkspace();
  const { membersByUserId } = useWorkspaceMembersLookup(workspaceId);

  const {
    notes,
    total,
    isLoading,
    isError,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useNotes(workspaceId, entityType, entityId);

  const {
    createNote,
    isCreatingNote,
    updateNote,
    isUpdatingNote,
    deleteNote,
    isDeletingNote,
  } = useNoteMutations(workspaceId, entityType, entityId);

  const [draft, setDraft] = useState('');
  const [draftError, setDraftError] = useState<string | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<NoteResponse | null>(null);

  useEffect(() => {
    setDraft('');
    setDraftError(null);
    setEditingNoteId(null);
    setEditDraft('');
    setEditError(null);
    setDeleteTarget(null);
  }, [workspaceId, entityId]);

  const canManageNote = (note: NoteResponse): boolean => {
    if (workspace.role === 'owner' || workspace.role === 'admin') return true;
    return Boolean(user?.id && note.createdBy === user.id);
  };

  const resolveAuthorName = (note: NoteResponse): string => {
    if (note.createdBy) {
      const member = membersByUserId.get(note.createdBy);
      if (member) return member.user.name;
    }
    if (note.creatorDisplayName) {
      return `${note.creatorDisplayName} (Former member)`;
    }
    return 'Former workspace member';
  };

  const handleCreate = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) {
      setDraftError('Note body is required');
      return;
    }
    if (trimmed.length > 10000) {
      setDraftError('Note body cannot exceed 10,000 characters');
      return;
    }
    setDraftError(null);
    try {
      await createNote(trimmed);
      setDraft('');
    } catch {
      // Surfacing handled by toast
    }
  };

  const handleSaveEdit = async (noteId: string) => {
    const trimmed = editDraft.trim();
    if (!trimmed) {
      setEditError('Note body is required');
      return;
    }
    if (trimmed.length > 10000) {
      setEditError('Note body cannot exceed 10,000 characters');
      return;
    }
    setEditError(null);
    try {
      await updateNote({ noteId, body: trimmed });
      setEditingNoteId(null);
      setEditDraft('');
    } catch {
      // Surfacing handled by toast
    }
  };

  return (
    <section
      aria-label="Notes"
      className="rounded-lg border border-stroke bg-surface p-5 space-y-4"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-content-muted" />
          <h2 className="text-sm font-semibold text-content">
            Notes{total > 0 ? ` (${total})` : ''}
          </h2>
        </div>
      </div>

      <form onSubmit={(e) => void handleCreate(e)} className="space-y-2">
        <textarea
          aria-label="Add a note"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            if (draftError) setDraftError(null);
          }}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              void handleCreate();
            }
          }}
          rows={3}
          placeholder="Write a plain-text note..."
          disabled={isCreatingNote}
          className="w-full rounded-md border border-stroke bg-surface px-3 py-2 text-xs text-content placeholder:text-content-faint focus:border-accent focus:outline-none resize-y"
        />
        {draftError && <p className="text-[11px] text-danger">{draftError}</p>}
        <div className="flex items-center justify-between">
          <span className="text-[11px] text-content-faint">
            Plain text · Ctrl/Cmd+Enter to save
          </span>
          <Button
            type="submit"
            size="sm"
            disabled={isCreatingNote || !draft.trim()}
            isLoading={isCreatingNote}
          >
            Add note
          </Button>
        </div>
      </form>

      {isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-16 w-full rounded" />
          <Skeleton className="h-16 w-full rounded" />
        </div>
      ) : isError ? (
        <div className="rounded border border-danger/30 bg-danger/5 p-3 text-xs flex items-center justify-between">
          <span className="text-danger">Failed to load notes.</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      ) : notes.length === 0 ? (
        <p className="text-xs text-content-muted py-2">No notes yet.</p>
      ) : (
        <div className="space-y-3">
          {notes.map((note) => {
            const isEditing = editingNoteId === note.id;
            const editable = canManageNote(note);
            return (
              <article
                key={note.id}
                className="rounded-md border border-stroke bg-surface-subtle/40 p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] text-content-muted flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-content">
                      {resolveAuthorName(note)}
                    </span>
                    <span>·</span>
                    <time dateTime={note.createdAt}>
                      {formatTimestamp(note.createdAt)}
                    </time>
                    {note.updatedAt !== note.createdAt && (
                      <span className="text-content-faint">(edited)</span>
                    )}
                  </div>

                  {editable && !isEditing && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label="Edit note"
                        onClick={() => {
                          setEditingNoteId(note.id);
                          setEditDraft(note.body);
                          setEditError(null);
                        }}
                        className="p-1 text-content-muted hover:text-content rounded hover:bg-surface-hover"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Delete note"
                        onClick={() => setDeleteTarget(note)}
                        className="p-1 text-content-muted hover:text-danger rounded hover:bg-surface-hover"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {isEditing ? (
                  <div className="space-y-2">
                    <textarea
                      aria-label="Edit note body"
                      value={editDraft}
                      onChange={(e) => {
                        setEditDraft(e.target.value);
                        if (editError) setEditError(null);
                      }}
                      rows={3}
                      disabled={isUpdatingNote}
                      className="w-full rounded-md border border-stroke bg-surface px-2.5 py-1.5 text-xs text-content focus:border-accent focus:outline-none"
                    />
                    {editError && <p className="text-[11px] text-danger">{editError}</p>}
                    <div className="flex items-center gap-2 justify-end">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setEditingNoteId(null);
                          setEditDraft('');
                          setEditError(null);
                        }}
                        disabled={isUpdatingNote}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void handleSaveEdit(note.id)}
                        isLoading={isUpdatingNote}
                        disabled={isUpdatingNote}
                      >
                        Save
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="whitespace-pre-wrap text-xs text-content break-words">
                    {note.body}
                  </p>
                )}
              </article>
            );
          })}

          {hasNextPage && (
            <div className="pt-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void fetchNextPage()}
                isLoading={isFetchingNextPage}
                disabled={isFetchingNextPage}
              >
                Load more notes
              </Button>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete Note"
        description="Are you sure you want to delete this note? This action cannot be undone."
        confirmLabel="Delete note"
        variant="danger"
        isLoading={isDeletingNote}
        onConfirm={async () => {
          if (!deleteTarget) return;
          await deleteNote(deleteTarget.id);
          setDeleteTarget(null);
        }}
      />
    </section>
  );
}
