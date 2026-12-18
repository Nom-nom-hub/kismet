import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { KeyRound, Mail } from 'lucide-react';
import { Badge, Button, Input, Panel, useToast } from '@kismet/ui';
import { apiRequest, fieldErrors, isApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'long' }).format(date);
}

/** Account settings: read-only account facts and the password change form. */
export function AccountSettings() {
  const { me } = useAuth();
  const { toast } = useToast();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);

  const mutation = useMutation({
    mutationFn: (payload: { currentPassword: string; newPassword: string }) =>
      apiRequest<{ changed: true }>('/api/v1/auth/change-password', {
        method: 'POST',
        body: payload,
      }),
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setFormError(null);
      setClientErrors({});
      setSaved(true);
      toast({
        title: 'Password changed',
        description: 'Other sessions were signed out. This device stays signed in.',
        variant: 'success',
      });
    },
    onError: (error) => {
      const fields = fieldErrors(error);
      setClientErrors(fields);
      const message = isApiError(error) ? error.message : 'Could not change your password.';
      setFormError(fields.password ?? fields.currentPassword ?? message);
      setSaved(false);
    },
  });

  if (!me) return null;
  const { user } = me;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaved(false);
    const errors: Record<string, string> = {};
    if (!currentPassword) errors.currentPassword = 'Enter your current password';
    if (newPassword.length < 10) errors.password = 'New password must be at least 10 characters';
    if (newPassword && newPassword === currentPassword) {
      errors.password = 'Choose a password that is different from your current one';
    }
    if (confirmPassword !== newPassword) errors.confirmPassword = 'Passwords do not match';
    setClientErrors(errors);
    if (Object.keys(errors).length > 0) {
      setFormError(null);
      return;
    }
    setFormError(null);
    mutation.mutate({ currentPassword, newPassword });
  };

  return (
    <div className="space-y-6">
      <Panel className="p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <Mail className="size-4 text-ember-400" aria-hidden="true" />
          <h2 className="text-xl text-cream-50">Account details</h2>
        </div>
        <dl className="mt-5 grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs font-medium tracking-[0.06em] text-cream-500 uppercase">
              Email
            </dt>
            <dd className="mt-1 flex flex-wrap items-center gap-2 text-sm text-cream-100">
              <span className="break-all">{user.email}</span>
              {user.emailVerified ? (
                <Badge tone="tide">Verified</Badge>
              ) : (
                <Badge tone="warning">Not verified</Badge>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium tracking-[0.06em] text-cream-500 uppercase">
              Username
            </dt>
            <dd className="mt-1 text-sm text-cream-100">@{user.username}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium tracking-[0.06em] text-cream-500 uppercase">
              Date of birth
            </dt>
            <dd className="mt-1 text-sm text-cream-100">{formatDate(user.dateOfBirth)}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium tracking-[0.06em] text-cream-500 uppercase">
              Member since
            </dt>
            <dd className="mt-1 text-sm text-cream-100">{formatDate(user.createdAt)}</dd>
          </div>
        </dl>
        {!user.emailVerified ? (
          <p className="mt-4 rounded-md border border-warning-500/30 bg-warning-500/10 px-4 py-3 text-sm text-warning-200">
            Your email is not verified yet.{' '}
            <Link
              to={`/verify-email?email=${encodeURIComponent(user.email)}`}
              className="font-medium underline underline-offset-2 hover:text-warning-100"
            >
              Verify your email
            </Link>{' '}
            to secure your account.
          </p>
        ) : null}
        <p className="mt-4 text-xs leading-relaxed text-cream-500">
          Your email address is private. It is never shown on your public profile, and other members
          cannot search for you by email.
        </p>
      </Panel>

      <Panel className="p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <KeyRound className="size-4 text-tide-300" aria-hidden="true" />
          <h2 className="text-xl text-cream-50">Change password</h2>
        </div>
        <p className="mt-2 text-sm text-cream-400">
          Changing your password signs out every other device. This session stays active.
        </p>
        <form className="mt-5 max-w-md space-y-4" onSubmit={handleSubmit} noValidate>
          <Input
            id="current-password"
            type="password"
            label="Current password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            error={clientErrors.currentPassword}
            required
          />
          <Input
            id="new-password"
            type="password"
            label="New password"
            hint="At least 10 characters. Avoid your name, username or email."
            autoComplete="new-password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            error={clientErrors.password}
            required
          />
          <Input
            id="confirm-password"
            type="password"
            label="Confirm new password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            error={clientErrors.confirmPassword}
            required
          />
          {formError ? (
            <p
              role="alert"
              className="rounded-md border border-danger-500/30 bg-danger-500/10 px-4 py-3 text-sm text-danger-300"
            >
              {formError}
            </p>
          ) : null}
          {saved ? (
            <p
              role="status"
              className="rounded-md border border-tide-500/30 bg-tide-500/10 px-4 py-3 text-sm text-tide-300"
            >
              Password updated. Other devices have been signed out.
            </p>
          ) : null}
          <Button type="submit" loading={mutation.isPending}>
            Update password
          </Button>
        </form>
      </Panel>
    </div>
  );
}
