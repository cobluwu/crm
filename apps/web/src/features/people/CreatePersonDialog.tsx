import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '../../components/ui/dialog';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { useActiveWorkspace } from '../workspaces/workspace-context';
import { useFieldDefinitions } from '../fields/use-field-definitions';
import { CompanyPicker, CompanySummary } from '../records/CompanyPicker';
import { api, apiEndpoints, ApiClientError } from '../../lib/api-client';
import { PersonResponse, CreatePersonInput } from '@crm/shared';
import { useToast } from '../../components/ui/toast';

interface CreatePersonDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (person: PersonResponse) => void;
}

export function CreatePersonDialog({
  open,
  onOpenChange,
  onCreated,
}: CreatePersonDialogProps) {
  const { workspace } = useActiveWorkspace();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const { data: customFieldDefs = [] } = useFieldDefinitions(workspace.id, 'person');
  const activeCustomDefs = customFieldDefs.filter((d) => !d.archivedAt);

  // Form states
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [city, setCity] = useState('');
  const [company, setCompany] = useState<CompanySummary | null>(null);
  const [customFields, setCustomFields] = useState<Record<string, unknown>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setFirstName('');
    setLastName('');
    setEmail('');
    setPhone('');
    setJobTitle('');
    setCity('');
    setCompany(null);
    setCustomFields({});
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!firstName.trim()) {
      setError('First name is required');
      return;
    }

    setSubmitting(true);
    try {
      const payload: CreatePersonInput = {
        first_name: firstName.trim(),
        last_name: lastName.trim() || null,
        email: email.trim() || null,
        phone: phone.trim() || null,
        job_title: jobTitle.trim() || null,
        city: city.trim() || null,
        company_id: company ? company.id : null,
        custom_fields: customFields,
      };

      const created = await api.post<PersonResponse>(
        apiEndpoints.people.create(workspace.id),
        payload,
      );

      // Invalidate people lists
      queryClient.invalidateQueries({
        queryKey: ['workspace', workspace.id, 'people'],
      });

      showToast('Person created successfully', 'success');
      onOpenChange(false);
      resetForm();

      if (onCreated) {
        onCreated(created);
      } else {
        navigate(`/w/${workspace.slug}/people/${created.id}`);
      }
    } catch (err: unknown) {
      let msg = 'Failed to create person';
      if (err instanceof ApiClientError) {
        if (err.status === 409) {
          msg = 'A person with this email already exists in this workspace';
        } else if (err.message) {
          msg = err.message;
        }
      }
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New Person</DialogTitle>
          <DialogDescription>
            Add a contact to {workspace.name}.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          {error && (
            <div className="rounded border border-danger/40 bg-danger/10 p-2.5 text-xs text-danger font-medium">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-content">First Name *</label>
              <Input
                placeholder="Jane"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                required
                autoFocus
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-content">Last Name</label>
              <Input
                placeholder="Doe"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-content">Email</label>
              <Input
                type="email"
                placeholder="jane@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-content">Phone</label>
              <Input
                placeholder="+1 555-0199"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-content">Job Title</label>
              <Input
                placeholder="VP Engineering"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-content">City</label>
              <Input
                placeholder="San Francisco"
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-content">Company</label>
            <CompanyPicker
              workspaceId={workspace.id}
              value={company}
              onChange={setCompany}
            />
          </div>

          {/* Custom Fields Section */}
          {activeCustomDefs.length > 0 && (
            <div className="pt-2 border-t border-stroke space-y-3">
              <span className="text-[11px] font-semibold text-content-faint uppercase tracking-wider">
                Custom Fields
              </span>
              <div className="grid grid-cols-2 gap-3">
                {activeCustomDefs.map((def) => {
                  const val = customFields[def.key];
                  return (
                    <div key={def.id} className="space-y-1">
                      <label className="text-xs font-medium text-content">{def.label}</label>
                      {def.type === 'boolean' ? (
                        <select
                          value={val === true ? 'true' : val === false ? 'false' : ''}
                          onChange={(e) =>
                            setCustomFields({
                              ...customFields,
                              [def.key]: e.target.value === 'true',
                            })
                          }
                          className="h-8 w-full rounded border border-stroke bg-surface px-2 text-xs text-content outline-none"
                        >
                          <option value="">Unset</option>
                          <option value="true">Yes</option>
                          <option value="false">No</option>
                        </select>
                      ) : def.type === 'select' && Array.isArray(def.options) ? (
                        <select
                          value={typeof val === 'string' ? val : ''}
                          onChange={(e) =>
                            setCustomFields({
                              ...customFields,
                              [def.key]: e.target.value || null,
                            })
                          }
                          className="h-8 w-full rounded border border-stroke bg-surface px-2 text-xs text-content outline-none"
                        >
                          <option value="">Select option...</option>
                          {(def.options as string[]).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : def.type === 'date' ? (
                        <Input
                          type="date"
                          value={typeof val === 'string' ? val.substring(0, 10) : ''}
                          onChange={(e) =>
                            setCustomFields({
                              ...customFields,
                              [def.key]: e.target.value ? new Date(e.target.value).toISOString() : null,
                            })
                          }
                        />
                      ) : def.type === 'number' ? (
                        <Input
                          type="number"
                          value={typeof val === 'number' || typeof val === 'string' ? val : ''}
                          onChange={(e) =>
                            setCustomFields({
                              ...customFields,
                              [def.key]: e.target.value === '' ? null : Number(e.target.value),
                            })
                          }
                        />
                      ) : (
                        <Input
                          placeholder={def.label}
                          value={typeof val === 'string' || typeof val === 'number' ? String(val) : ''}
                          onChange={(e) =>
                            setCustomFields({
                              ...customFields,
                              [def.key]: e.target.value,
                            })
                          }
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={submitting}>
              Create Person
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
