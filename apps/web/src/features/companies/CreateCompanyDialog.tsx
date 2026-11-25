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
import { api, apiEndpoints, ApiClientError } from '../../lib/api-client';
import { CompanyResponse, CreateCompanyInput } from '@crm/shared';
import { useToast } from '../../components/ui/toast';

interface CreateCompanyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (company: CompanyResponse) => void;
}

export function CreateCompanyDialog({
  open,
  onOpenChange,
  onCreated,
}: CreateCompanyDialogProps) {
  const { workspace } = useActiveWorkspace();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const { data: customFieldDefs = [] } = useFieldDefinitions(workspace.id, 'company');
  const activeCustomDefs = customFieldDefs.filter((d) => !d.archivedAt);

  // Form states
  const [name, setName] = useState('');
  const [domain, setDomain] = useState('');
  const [industry, setIndustry] = useState('');
  const [employees, setEmployees] = useState<number | ''>('');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('');
  const [customFields, setCustomFields] = useState<Record<string, unknown>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setName('');
    setDomain('');
    setIndustry('');
    setEmployees('');
    setCity('');
    setCountry('');
    setCustomFields({});
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError('Company name is required');
      return;
    }

    setSubmitting(true);
    try {
      const payload: CreateCompanyInput = {
        name: name.trim(),
        domain: domain.trim() || null,
        industry: industry.trim() || null,
        employees: employees === '' ? null : Number(employees),
        city: city.trim() || null,
        country: country.trim() || null,
        custom_fields: customFields,
      };

      const created = await api.post<CompanyResponse>(
        apiEndpoints.companies.create(workspace.id),
        payload,
      );

      queryClient.invalidateQueries({
        queryKey: ['workspace', workspace.id, 'companies'],
      });

      showToast('Company created successfully', 'success');
      onOpenChange(false);
      resetForm();

      if (onCreated) {
        onCreated(created);
      } else {
        navigate(`/w/${workspace.slug}/companies/${created.id}`);
      }
    } catch (err: unknown) {
      let msg = 'Failed to create company';
      if (err instanceof ApiClientError) {
        if (err.status === 409) {
          msg = 'A company with this name already exists in this workspace';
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
          <DialogTitle>New Company</DialogTitle>
          <DialogDescription>
            Add an organization or client to {workspace.name}.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          {error && (
            <div className="rounded border border-danger/40 bg-danger/10 p-2.5 text-xs text-danger font-medium">
              {error}
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs font-medium text-content">Company Name *</label>
            <Input
              placeholder="Acme Corp"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              autoFocus
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-content">Domain</label>
              <Input
                placeholder="acme.com"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-content">Industry</label>
              <Input
                placeholder="Software"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-content">Employees</label>
              <Input
                type="number"
                placeholder="150"
                value={employees}
                onChange={(e) => setEmployees(e.target.value === '' ? '' : Number(e.target.value))}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-content">City</label>
              <Input
                placeholder="New York"
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-content">Country</label>
              <Input
                placeholder="USA"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
              />
            </div>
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
              Create Company
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
