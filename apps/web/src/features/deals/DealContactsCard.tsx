import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Star, Trash2, Users } from 'lucide-react';
import {
  AddDealPersonInput,
  DealContactSummary,
  UpdateDealPersonInput,
} from '@crm/shared';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { PersonPicker, PersonSummary } from './PersonPicker';

interface DealContactsCardProps {
  workspaceId: string;
  dealId: string;
  workspaceSlug: string;
  contacts: DealContactSummary[];
  isMutating?: boolean;
  onAddContact: (input: AddDealPersonInput) => Promise<unknown>;
  onUpdateContact: (args: {
    personId: string;
    input: UpdateDealPersonInput;
  }) => Promise<unknown>;
  onRemoveContact: (personId: string) => Promise<unknown>;
}

export function DealContactsCard({
  workspaceId,
  dealId,
  workspaceSlug,
  contacts,
  isMutating = false,
  onAddContact,
  onUpdateContact,
  onRemoveContact,
}: DealContactsCardProps) {
  const [addingOpen, setAddingOpen] = useState(false);
  const [selectedPerson, setSelectedPerson] = useState<PersonSummary | null>(null);
  const [newRole, setNewRole] = useState('');
  const [newIsPrimary, setNewIsPrimary] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const [editingRolePersonId, setEditingRolePersonId] = useState<string | null>(
    null,
  );
  const [roleDraft, setRoleDraft] = useState('');

  useEffect(() => {
    setAddingOpen(false);
    setSelectedPerson(null);
    setNewRole('');
    setNewIsPrimary(false);
    setAddError(null);
    setEditingRolePersonId(null);
    setRoleDraft('');
  }, [workspaceId, dealId]);

  const handleOpenAdd = () => {
    setAddError(null);
    setSelectedPerson(null);
    setNewRole('');
    setNewIsPrimary(contacts.length === 0);
    setAddingOpen(true);
  };

  const handleSubmitAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);
    if (!selectedPerson) {
      setAddError('Select a contact first.');
      return;
    }
    if (contacts.some((c) => c.personId === selectedPerson.id)) {
      setAddError('This contact is already linked to this deal.');
      return;
    }

    try {
      await onAddContact({
        person_id: selectedPerson.id,
        is_primary: newIsPrimary,
        role: newRole.trim() || null,
      });
      setSelectedPerson(null);
      setNewRole('');
      setNewIsPrimary(false);
      setAddingOpen(false);
    } catch {
      // Toast handled in mutation hook
    }
  };

  const handleSaveRole = async (contact: DealContactSummary) => {
    const normalized = roleDraft.trim() || null;
    if (normalized === (contact.role ?? null)) {
      setEditingRolePersonId(null);
      return;
    }
    try {
      await onUpdateContact({
        personId: contact.personId,
        input: { role: normalized },
      });
      setEditingRolePersonId(null);
    } catch {
      // handled by mutation hook
    }
  };

  return (
    <section
      aria-label="Associated contacts"
      className="rounded-lg border border-stroke bg-surface p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-content-muted" />
          <h2 className="text-xs font-semibold text-content-faint dark:text-content-muted uppercase tracking-wider">
            Contacts ({contacts.length})
          </h2>
        </div>

        {!addingOpen && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleOpenAdd}
            disabled={isMutating}
            className="h-7 gap-1 text-xs"
          >
            <Plus className="h-3 w-3" />
            <span>Add contact</span>
          </Button>
        )}
      </div>

      {addingOpen && (
        <form
          onSubmit={handleSubmitAdd}
          className="rounded border border-stroke bg-surface-subtle p-3 space-y-2.5 text-xs"
        >
          {addError && (
            <p role="alert" className="text-[11px] text-danger">
              {addError}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <span className="text-[11px] text-content-muted">Person</span>
              <PersonPicker
                workspaceId={workspaceId}
                value={selectedPerson}
                onChange={(person) => {
                  setSelectedPerson(person);
                  if (addError) setAddError(null);
                }}
                disabled={isMutating}
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="deal-add-contact-role"
                className="block text-[11px] text-content-muted"
              >
                Role (optional)
              </label>
              <Input
                id="deal-add-contact-role"
                name="contactRole"
                maxLength={80}
                placeholder="e.g. Decision Maker, Champion"
                value={newRole}
                onChange={(e) => setNewRole(e.target.value)}
                disabled={isMutating}
                className="h-8 text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-content-muted cursor-pointer">
              <input
                type="checkbox"
                checked={newIsPrimary}
                onChange={(e) => setNewIsPrimary(e.target.checked)}
                disabled={isMutating}
                className="rounded border-stroke text-accent focus:ring-accent"
              />
              <span>Set as primary contact</span>
            </label>

            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={isMutating}
                onClick={() => setAddingOpen(false)}
                className="h-7 text-[11px]"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                isLoading={isMutating}
                disabled={isMutating}
                className="h-7 text-[11px]"
              >
                Link contact
              </Button>
            </div>
          </div>
        </form>
      )}

      {contacts.length === 0 ? (
        <div className="rounded border border-dashed border-stroke bg-surface-subtle/40 p-5 text-center text-xs text-content-muted">
          No contacts linked to this deal yet.
        </div>
      ) : (
        <div className="divide-y divide-stroke rounded border border-stroke bg-surface text-xs">
          {contacts.map((contact) => {
            const fullName = `${contact.firstName}${
              contact.lastName ? ` ${contact.lastName}` : ''
            }`;
            const isEditingRole = editingRolePersonId === contact.personId;

            return (
              <div
                key={contact.personId}
                data-deal-contact-id={contact.personId}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2.5"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Link
                      to={`/w/${workspaceSlug}/people/${contact.personId}`}
                      className="font-medium text-content hover:text-accent hover:underline truncate"
                    >
                      {fullName}
                    </Link>
                    {contact.isPrimary && (
                      <Badge variant="admin" className="text-[10px]">
                        Primary
                      </Badge>
                    )}
                    {!isEditingRole && contact.role && (
                      <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[10px] text-content-muted">
                        {contact.role}
                      </span>
                    )}
                  </div>
                  {contact.email && (
                    <p className="text-[11px] text-content-muted truncate">
                      {contact.email}
                    </p>
                  )}

                  {isEditingRole && (
                    <div className="flex items-center gap-1.5 pt-1">
                      <Input
                        aria-label={`Role for ${fullName}`}
                        maxLength={80}
                        placeholder="Role (e.g. Champion)"
                        value={roleDraft}
                        disabled={isMutating}
                        autoFocus
                        onChange={(e) => setRoleDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleSaveRole(contact);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            setEditingRolePersonId(null);
                          }
                        }}
                        className="h-7 w-44 text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        disabled={isMutating}
                        onClick={() => void handleSaveRole(contact)}
                        className="h-7 text-[11px]"
                      >
                        Save
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isMutating}
                        onClick={() => setEditingRolePersonId(null)}
                        className="h-7 text-[11px]"
                      >
                        Cancel
                      </Button>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {!contact.isPrimary && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={isMutating}
                      aria-label={`Set ${fullName} as primary contact`}
                      onClick={() =>
                        void onUpdateContact({
                          personId: contact.personId,
                          input: { is_primary: true },
                        }).catch(() => undefined)
                      }
                      className="h-7 gap-1 px-2 text-[11px] text-content-muted hover:text-content"
                    >
                      <Star className="h-3 w-3" />
                      <span>Set primary</span>
                    </Button>
                  )}

                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={isMutating}
                    aria-label={`Edit role for ${fullName}`}
                    title="Edit contact role"
                    onClick={() => {
                      setEditingRolePersonId(contact.personId);
                      setRoleDraft(contact.role ?? '');
                    }}
                    className="h-7 w-7 text-content-muted hover:text-content"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>

                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={isMutating}
                    aria-label={`Remove ${fullName} from deal`}
                    title="Remove contact from deal"
                    onClick={() =>
                      void onRemoveContact(contact.personId).catch(
                        () => undefined,
                      )
                    }
                    className="h-7 w-7 text-content-muted hover:text-danger"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
