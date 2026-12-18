import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { AlertTriangle, Download, FileJson, Trash2 } from 'lucide-react';
import type { AccountExport } from '@kismet/shared';
import { Button, Dialog, Input, Panel, useToast } from '@kismet/ui';
import { apiRequest, fieldErrors, isApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';

/** Data controls: export own data as JSON, and delete (anonymise) the account. */
export function DataSettings() {
  const { me, setMe, refresh } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteFields, setDeleteFields] = useState<Record<string, string>>({});

  const exportMutation = useMutation({
    mutationFn: () => apiRequest<AccountExport>('/api/v1/me/export'),
    onSuccess: (data) => {
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `kismet-export-${data.user.username}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast({
        title: 'Export downloaded',
        description: 'Your data was saved as a JSON file in your downloads folder.',
        variant: 'success',
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (payload: { password: string; confirm: string }) =>
      apiRequest<{ deleted: true }>('/api/v1/me', { method: 'DELETE', body: payload }),
    onSuccess: async () => {
      setDialogOpen(false);
      setMe(null);
      toast({
        title: 'Account deleted',
        description: 'Your profile was removed and your sessions were signed out.',
        variant: 'success',
      });
      navigate('/', { replace: true });
      await refresh();
    },
    onError: (error) => {
      const fields = fieldErrors(error);
      setDeleteFields(fields);
      setDeleteError(
        fields.password ??
          fields.confirm ??
          (isApiError(error) ? error.message : 'Could not delete your account.'),
      );
    },
  });

  if (!me) return null;

  const closeDialog = () => {
    if (deleteMutation.isPending) return;
    setDialogOpen(false);
    setPassword('');
    setConfirm('');
    setDeleteError(null);
    setDeleteFields({});
  };

  const openDialog = () => {
    setPassword('');
    setConfirm('');
    setDeleteError(null);
    setDeleteFields({});
    setDialogOpen(true);
  };

  const handleDelete = () => {
    setDeleteError(null);
    const fields: Record<string, string> = {};
    if (!password) fields.password = 'Enter your password to confirm';
    if (confirm !== 'DELETE') fields.confirm = 'Type DELETE in capital letters to confirm';
    setDeleteFields(fields);
    if (Object.keys(fields).length > 0) return;
    deleteMutation.mutate({ password, confirm });
  };

  return (
    <div className="space-y-6">
      <Panel className="p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <FileJson className="size-4 text-tide-300" aria-hidden="true" />
          <h2 className="text-xl text-cream-50">Export your data</h2>
        </div>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-cream-400">
          Download a JSON file with your account details, profile, preferences, active and past
          sessions, restrictions and your audit history. Password hashes and session tokens are
          never included.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button
            variant="secondary"
            onClick={() => exportMutation.mutate()}
            loading={exportMutation.isPending}
            leftIcon={<Download className="size-4" aria-hidden="true" />}
          >
            Download my data
          </Button>
          {exportMutation.isError ? (
            <span role="alert" className="text-sm text-danger-300">
              {isApiError(exportMutation.error)
                ? exportMutation.error.message
                : 'Could not create your export. Try again.'}
            </span>
          ) : null}
        </div>
      </Panel>

      <Panel className="border-danger-500/30 p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <AlertTriangle className="size-4 text-danger-400" aria-hidden="true" />
          <h2 className="text-xl text-cream-50">Delete account</h2>
        </div>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-cream-400">
          Deleting your account is immediate. Here is exactly what happens:
        </p>
        <ul className="mt-3 max-w-2xl list-disc space-y-1.5 pl-5 text-sm text-cream-400">
          <li>Your sessions are revoked on every device, including this one.</li>
          <li>Your email, username, password and profile content are removed.</li>
          <li>Your profile is no longer visible to anyone, and your username is released.</li>
          <li>
            A de-identified record is kept only where needed for safety, moderation history and
            legal obligations.
          </li>
          <li>This cannot be undone. Export your data first if you want a copy.</li>
        </ul>
        <div className="mt-5">
          <Button
            variant="danger"
            onClick={openDialog}
            leftIcon={<Trash2 className="size-4" aria-hidden="true" />}
          >
            Delete my account
          </Button>
        </div>
      </Panel>

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => (open ? setDialogOpen(true) : closeDialog())}
        title="Delete your account?"
        description="This signs you out everywhere and permanently removes your profile. Enter your password and type DELETE to confirm."
        footer={
          <>
            <Button variant="ghost" onClick={closeDialog} disabled={deleteMutation.isPending}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={handleDelete}
              loading={deleteMutation.isPending}
              leftIcon={<Trash2 className="size-4" aria-hidden="true" />}
            >
              Delete account
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            id="delete-password"
            type="password"
            label="Current password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            error={deleteFields.password}
            required
          />
          <Input
            id="delete-confirm"
            label="Type DELETE to confirm"
            placeholder="DELETE"
            autoComplete="off"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            error={deleteFields.confirm}
            required
          />
          {deleteError ? (
            <p
              role="alert"
              className="rounded-md border border-danger-500/30 bg-danger-500/10 px-4 py-3 text-sm text-danger-300"
            >
              {deleteError}
            </p>
          ) : null}
        </div>
      </Dialog>
    </div>
  );
}
